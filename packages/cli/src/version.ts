import packageJson from '#package.json' with { type: 'json' };

// Set by tsdown.config.ts at build time; not defined when run from source.
declare const __COMMIT_SHA__: string | undefined;

const commit = typeof __COMMIT_SHA__ === 'undefined' ? '' : __COMMIT_SHA__;

/** e.g. `0.1.0 (23651b463)`, or just `0.1.0` when the commit is unknown. */
export const version = commit
  ? `${packageJson.version} (${commit})`
  : packageJson.version;
