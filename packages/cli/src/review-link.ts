import { spawn } from 'node:child_process';

/**
 * After `ly submit`: the Lythium web page for the submitted PRs, and whether
 * to open it in a browser (LYT-107).
 */

/** The local web app (`pnpm --filter web dev`), the only documented default. */
export const DEFAULT_REVIEW_ORIGIN = 'http://localhost:5173';

/** `MAX_STACK_PRS` in the web app's `stackNav.ts`, which ignores longer lists. */
export const MAX_STACK_PRS = 50;

/** One submitted PR, bottom of the stack first. */
export interface SubmittedPR {
  number: number;
  /** This submit opened the PR (rather than updating an existing one). */
  created: boolean;
}

/** A refused value isn't returned, so its credentials can't reach a log. */
export type ReviewOrigin = { ok: true; origin: string } | { ok: false };

/**
 * The web origin from `LY_REVIEW_URL`, or the local default. Only an http(s)
 * origin is accepted: no path, query or credentials, so nothing but the PR
 * route and its stack ever ends up in the link.
 */
export function reviewOrigin(env: NodeJS.ProcessEnv): ReviewOrigin {
  const value = env.LY_REVIEW_URL?.trim();
  if (!value) return { ok: true, origin: DEFAULT_REVIEW_ORIGIN };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false };
  }
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    return { ok: false };
  }
  return { ok: true, origin: url.origin };
}

/**
 * Where the author lands: the first PR this submit created (the bottom of a
 * new stack, or the first PR added to an existing one), else the bottom PR.
 */
export function landingPR(prs: SubmittedPR[]): SubmittedPR | null {
  return prs.find((p) => p.created) ?? prs[0] ?? null;
}

/**
 * The web page for `landing`. With more than one submitted PR, `stack` lists
 * them bottom to top so the page can step through all of them; it is only
 * navigation, the web app checks access to each PR on its own. A stack over
 * `MAX_STACK_PRS` is cut to that many, from `landing` up where possible: the
 * page already links the PRs below it.
 */
export function reviewUrl(opts: {
  origin: string;
  owner: string;
  repo: string;
  landing: number;
  stack: number[];
}): string {
  const path = `/pr/${encodeURIComponent(opts.owner)}/${encodeURIComponent(opts.repo)}/${opts.landing}`;
  const start = Math.max(
    0,
    Math.min(
      opts.stack.indexOf(opts.landing),
      opts.stack.length - MAX_STACK_PRS,
    ),
  );
  const stack = opts.stack.slice(start, start + MAX_STACK_PRS);
  const query = stack.length > 1 ? `?stack=${stack.join(',')}` : '';
  return `${opts.origin}${path}${query}`;
}

/** `CI` set to anything but an explicit false, as CI providers do. */
export function isCI(env: NodeJS.ProcessEnv): boolean {
  const ci = env.CI?.trim().toLowerCase();
  return !!ci && ci !== '0' && ci !== 'false';
}

/**
 * Open the browser only when this submit created a PR, the user didn't pass
 * `--no-open`, and someone is at an interactive terminal outside CI.
 */
export function shouldOpen(opts: {
  created: boolean;
  open: boolean;
  env: NodeJS.ProcessEnv;
  interactive: boolean;
}): boolean {
  return opts.created && opts.open && opts.interactive && !isCI(opts.env);
}

/** The platform's URL opener, run without a shell; the URL is one argument. */
export function openerCommand(
  platform: NodeJS.Platform,
  url: string,
): { command: string; args: string[] } {
  if (platform === 'darwin') return { command: 'open', args: [url] };
  if (platform === 'win32') {
    // Not `start`, which is a cmd.exe builtin and would need a shell.
    return { command: 'rundll32', args: ['url.dll,FileProtocolHandler', url] };
  }
  return { command: 'xdg-open', args: [url] };
}

export type Spawn = typeof spawn;

/**
 * Start the opener and don't wait for it. Resolves to null once it started,
 * or to the reason it couldn't; never rejects, so a launch failure can't fail
 * the submit.
 */
export function openBrowser(
  url: string,
  platform: NodeJS.Platform = process.platform,
  spawnFn: Spawn = spawn,
): Promise<string | null> {
  if (!/^https?:\/\//.test(url)) return Promise.resolve('not a web URL');
  const { command, args } = openerCommand(platform, url);
  return new Promise((resolve) => {
    try {
      const child = spawnFn(command, args, {
        detached: true,
        stdio: 'ignore',
        shell: false,
      });
      child.once('error', (e) => resolve(e.message));
      child.once('spawn', () => {
        child.unref();
        resolve(null);
      });
    } catch (e) {
      resolve((e as Error).message);
    }
  });
}
