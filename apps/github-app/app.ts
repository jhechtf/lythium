import {
  and,
  type Database,
  eq,
  pullRequests,
  stackMembers,
} from '@lythium/db';
import { App } from '@octokit/app';
import type { EmitterWebhookEventName } from '@octokit/webhooks';
import { type Context, Hono } from 'hono';
import { parseStackSection } from './lib/parser.ts';

export interface WebhookConfig {
  appId: string;
  /** PEM contents, not a path. On Workers, PKCS#8 (`-----BEGIN PRIVATE KEY-----`). */
  privateKey: string;
  webhookSecret: string;
}

/** The database for one request, and how to let it go when the request ends. */
export interface DbLease {
  db: Database;
  release?: () => void;
}

export interface WebhookAppOptions {
  config: (c: Context) => WebhookConfig;
  /**
   * Node shares one pooled database across requests; Workers opens one per
   * request, because a connection opened during one request can't be used by
   * another.
   */
  db: (c: Context) => DbLease;
}

const HANDLED_ACTIONS = new Set([
  'opened',
  'edited',
  'synchronize',
  'reopened',
  'closed',
]);

/** A GitHub App whose webhook handlers write to `db`. */
function githubApp(config: WebhookConfig, db: Database) {
  const app = new App({
    appId: config.appId,
    privateKey: config.privateKey,
    webhooks: { secret: config.webhookSecret },
  });

  app.webhooks.on('pull_request', async ({ payload }) => {
    if (!HANDLED_ACTIONS.has(payload.action)) return;

    const owner = payload.repository.owner.login;
    const repo = payload.repository.name;
    const pr = payload.pull_request;

    await db
      .insert(pullRequests)
      .values({
        owner,
        repo,
        prNumber: pr.number,
        title: pr.title,
        state: pr.state,
        headRef: pr.head.ref,
        baseRef: pr.base.ref,
        htmlUrl: pr.html_url,
        createdAt: new Date(pr.created_at),
        updatedAt: new Date(pr.updated_at),
      })
      .onConflictDoUpdate({
        target: [pullRequests.owner, pullRequests.repo, pullRequests.prNumber],
        set: {
          title: pr.title,
          state: pr.state,
          headRef: pr.head.ref,
          baseRef: pr.base.ref,
          htmlUrl: pr.html_url,
          updatedAt: new Date(pr.updated_at),
        },
      });

    const members = parseStackSection(pr.body);

    await db
      .delete(stackMembers)
      .where(
        and(
          eq(stackMembers.owner, owner),
          eq(stackMembers.repo, repo),
          eq(stackMembers.sourcePrNumber, pr.number),
        ),
      );

    if (members.length > 0) {
      await db.insert(stackMembers).values(
        members.map((m) => ({
          owner,
          repo,
          sourcePrNumber: pr.number,
          memberPrNumber: m.prNumber,
          position: m.position,
          isCurrent: m.isCurrent,
        })),
      );
    }
  });

  app.webhooks.onError((error) => {
    console.error('Webhook error:', error);
  });

  return app;
}

export function createWebhookApp({ config, db }: WebhookAppOptions) {
  // Node shares one database, so it builds the GitHub App once. Workers gets a
  // new database, and so a new App, per request.
  const apps = new WeakMap<Database, App>();
  const appFor = (c: Context, database: Database) => {
    let app = apps.get(database);
    if (!app) {
      app = githubApp(config(c), database);
      apps.set(database, app);
    }
    return app;
  };

  return new Hono()
    .get('/health', (c) => c.json({ ok: true }))
    .post('/webhook', async (c) => {
      const lease = db(c);
      try {
        await appFor(c, lease.db).webhooks.verifyAndReceive({
          id: c.req.header('x-github-delivery') ?? '',
          name: c.req.header('x-github-event') as EmitterWebhookEventName,
          payload: await c.req.text(),
          signature: c.req.header('x-hub-signature-256') ?? '',
        });
        return c.json({ ok: true });
      } catch {
        return c.json({ error: 'Webhook verification failed' }, 400);
      } finally {
        lease.release?.();
      }
    });
}

export type AppType = ReturnType<typeof createWebhookApp>;
