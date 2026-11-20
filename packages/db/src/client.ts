import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export type Database = ReturnType<typeof createDb>['db'];

/**
 * A Drizzle client over postgres.js. On Node, create one and share it: it
 * keeps a connection pool. On Cloudflare Workers, create one per request
 * (with `max: 1`) and `sql.end()` it when the request finishes: Workers can't
 * use a connection opened during another request.
 */
export function createDb(
  databaseUrl: string,
  options?: postgres.Options<Record<string, postgres.PostgresType>>,
) {
  const sql = postgres(databaseUrl, options);
  const db = drizzle(sql, { schema });
  return { db, sql };
}

/**
 * Workers: one connection for one request. Call `close` when the request is
 * done (via `waitUntil`, so it can finish after the response). Meant to sit
 * behind Hyperdrive, which pools the real connections to Postgres.
 */
export function createRequestDb(databaseUrl: string) {
  const { db, sql } = createDb(databaseUrl, {
    max: 1,
    // Hyperdrive caches type information; skip postgres.js's lookup query.
    fetch_types: false,
  });
  return {
    db,
    close: () =>
      sql.end({ timeout: 5 }).catch((err: unknown) => {
        console.error('Closing the database connection failed:', err);
      }),
  };
}
