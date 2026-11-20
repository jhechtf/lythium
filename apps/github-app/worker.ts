/**
 * Cloudflare Workers entry (`wrangler.jsonc`). `main.ts` is the Node entry.
 */
import { createRequestDb } from '@lythium/db';
import type { Context } from 'hono';
import { createWebhookApp } from './app.ts';

interface Env {
  /** Postgres through Hyperdrive. */
  HYPERDRIVE: { connectionString: string };
  GITHUB_APP_ID: string;
  /** PEM contents in PKCS#8 form (`-----BEGIN PRIVATE KEY-----`). */
  GITHUB_APP_PRIVATE_KEY: string;
  GITHUB_WEBHOOK_SECRET: string;
}

type WorkerContext = Context<{ Bindings: Env }>;

export default createWebhookApp({
  config: (c: WorkerContext) => ({
    appId: c.env.GITHUB_APP_ID,
    privateKey: c.env.GITHUB_APP_PRIVATE_KEY,
    webhookSecret: c.env.GITHUB_WEBHOOK_SECRET,
  }),
  // One connection per request; it only connects on the first query, so a
  // delivery with a bad signature never reaches the database.
  db: (c: WorkerContext) => {
    const { db, close } = createRequestDb(c.env.HYPERDRIVE.connectionString);
    return { db, release: () => c.executionCtx.waitUntil(close()) };
  },
});
