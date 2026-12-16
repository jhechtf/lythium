/**
 * Cloudflare Workers entry (`wrangler.jsonc`). `main.ts` is the Node entry.
 *
 * Bindings and secrets other than `HYPERDRIVE` reach the app through
 * `process.env` (Workers fills it in with `nodejs_compat`), so the routes read
 * configuration the same way on both runtimes.
 */
import type { Context } from 'hono';
import { app } from './app.ts';
import { perRequestReviewDb, setReviewDbSource } from './review-context.ts';

interface Env {
  /** Postgres through Hyperdrive. Without it, guided-review routes answer 503. */
  HYPERDRIVE?: { connectionString: string };
}

setReviewDbSource(
  perRequestReviewDb((c: Context<{ Bindings: Env }>) => {
    return c.env?.HYPERDRIVE?.connectionString;
  }),
);

export default app;
