import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { serve } from '@hono/node-server';
import { createDb } from '@lythium/db';
import SmeeClient from 'smee-client';
import { createWebhookApp, type WebhookConfig } from './app.ts';

export type { AppType } from './app.ts';

const IS_DEV = process.env.NODE_ENV !== 'production';
const SMEE_PROXY = IS_DEV ? process.env.SMEE_PROXY : undefined;
const DATABASE_URL = process.env.DATABASE_URL;
const GITHUB_APP_ID = process.env.GITHUB_APP_ID;
const GITHUB_APP_PRIVATE_KEY = process.env.GITHUB_APP_PRIVATE_KEY;
const GITHUB_WEBHOOK_SECRET = process.env.GITHUB_WEBHOOK_SECRET;

if (!DATABASE_URL) throw new Error('DATABASE_URL is required');
if (!GITHUB_APP_ID) throw new Error('GITHUB_APP_ID is required');
if (!GITHUB_APP_PRIVATE_KEY)
  throw new Error('GITHUB_APP_PRIVATE_KEY is required');
if (!GITHUB_WEBHOOK_SECRET)
  throw new Error('GITHUB_WEBHOOK_SECRET is required');

// The private key may be the PEM itself or a path to a .pem file.
const privateKey = GITHUB_APP_PRIVATE_KEY.includes('-----BEGIN')
  ? GITHUB_APP_PRIVATE_KEY
  : await readFile(GITHUB_APP_PRIVATE_KEY, 'utf-8');

const config: WebhookConfig = {
  appId: GITHUB_APP_ID,
  privateKey,
  webhookSecret: GITHUB_WEBHOOK_SECRET,
};

// Node: one pooled connection shared by every request.
const { db } = createDb(DATABASE_URL);

const honoApp = createWebhookApp({
  config: () => config,
  db: () => ({ db }),
});

const port = Number(process.env.PORT ?? 3001);
if (IS_DEV && import.meta.main) {
  const smee = new SmeeClient({
    // biome-ignore lint/style/noNonNullAssertion: it's either going to be set or it won't work
    source: SMEE_PROXY!,
    target: 'http://localhost:3001/webhook',
    logger: console,
  });

  console.info('Forwarding Webhook Traffic in dev');
  await smee.start();
  process.on('beforeExit', () => {
    console.info('Stopping Smee port forwarding');
    smee.stop();
  });
}

console.log(`GitHub App webhook server listening on :${port}`);
serve({ fetch: honoApp.fetch, port });
