import { createHmac } from 'node:crypto';
import { pullRequests } from '@lythium/db';
import { createTestDb } from '@lythium/db/testing';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWebhookApp, type DbLease } from './app.ts';

const SECRET = 'webhook-secret';

const payload = (number: number) =>
  JSON.stringify({
    action: 'opened',
    repository: { name: 'repo', owner: { login: 'owner' } },
    pull_request: {
      number,
      title: 'A change',
      state: 'open',
      head: { ref: 'feature' },
      base: { ref: 'main' },
      html_url: `https://github.com/owner/repo/pull/${number}`,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      body: '',
    },
  });

const sign = (body: string) =>
  `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`;

describe('createWebhookApp', () => {
  let db: DbLease['db'];
  const release = vi.fn();
  const config = vi.fn(() => ({
    appId: '1',
    privateKey: 'unused: nothing here calls GitHub',
    webhookSecret: SECRET,
  }));

  beforeAll(async () => {
    db = (await createTestDb()) as unknown as DbLease['db'];
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    await db.delete(pullRequests);
  });

  const deliver = (
    app: ReturnType<typeof createWebhookApp>,
    body: string,
    signature = sign(body),
  ) =>
    app.request('/webhook', {
      method: 'POST',
      body,
      headers: {
        'x-github-delivery': 'delivery',
        'x-github-event': 'pull_request',
        'x-hub-signature-256': signature,
      },
    });

  it('stores a signed delivery, then releases the database once', async () => {
    let rowsAtRelease: Promise<unknown[]> | undefined;
    release.mockImplementationOnce(() => {
      rowsAtRelease = db.select().from(pullRequests).execute();
    });
    const app = createWebhookApp({ config, db: () => ({ db, release }) });

    const res = await deliver(app, payload(7));

    expect(res.status).toBe(200);
    expect(release).toHaveBeenCalledOnce();
    expect(await rowsAtRelease).toMatchObject([{ prNumber: 7 }]);
  });

  it('releases the database once when the signature is wrong', async () => {
    const app = createWebhookApp({ config, db: () => ({ db, release }) });

    const res = await deliver(app, payload(7), 'sha256=bad');

    expect(res.status).toBe(400);
    expect(release).toHaveBeenCalledOnce();
    expect(await db.select().from(pullRequests)).toEqual([]);
  });

  it('builds the GitHub App once for a shared database (Node)', async () => {
    const app = createWebhookApp({ config, db: () => ({ db }) });

    await deliver(app, payload(1));
    await deliver(app, payload(2));

    expect(config).toHaveBeenCalledOnce();
    // One set of handlers: each delivery is stored once.
    expect(await db.select().from(pullRequests)).toHaveLength(2);
  });

  it('builds a GitHub App per database (Workers)', async () => {
    const app = createWebhookApp({
      config,
      // A distinct object per request, like a per-request connection.
      db: () => ({ db: Object.create(db), release }),
    });

    await deliver(app, payload(1));
    await deliver(app, payload(2));

    expect(config).toHaveBeenCalledTimes(2);
    expect(release).toHaveBeenCalledTimes(2);
  });
});
