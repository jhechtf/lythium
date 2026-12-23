import { cancel, intro, isCancel, outro, password } from '@clack/prompts';
import { program } from 'commander';
import pc from 'picocolors';
import { resolveToken } from './auth-token.ts';
import {
  type Credential,
  deleteCredential,
  getCredential,
  setCredential,
} from './credentials.ts';
import {
  DeviceFlowError,
  fetchUser,
  GITHUB_HOST,
  GITHUB_PROVIDER,
  GithubUserError,
  githubClientId,
  pollForToken,
  requestDeviceCode,
} from './providers/github.ts';
import { LyError } from './store.ts';

export const auth = program
  .command('auth')
  .description('Manage authentication for publishing PRs to GitHub');

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8').trim();
}

/** Reads a PAT from stdin when piped (CI), otherwise prompts for it. */
async function readPat(): Promise<string> {
  if (!process.stdin.isTTY) return readStdin();

  console.log(
    pc.dim(
      'Create a token at: https://github.com/settings/tokens\n' +
        'Required scopes: repo, read:user',
    ),
  );
  const token = await password({ message: 'GitHub Personal Access Token:' });
  if (isCancel(token)) {
    cancel();
    process.exit(0);
  }
  return token as string;
}

async function loginWithToken(): Promise<void> {
  const token = await readPat();
  if (!token) {
    cancel('No token provided.');
    process.exit(1);
  }
  // Tokens are printable ASCII. Rejecting anything else up front keeps undici's
  // header error (which echoes the value) from printing the token.
  if (!/^[\x21-\x7e]+$/.test(token)) {
    cancel(
      'That token contains spaces, line breaks or other invalid characters.',
    );
    process.exit(1);
  }

  process.stdout.write(pc.dim('Validating token... '));
  let login: string;
  try {
    ({ login } = await fetchUser(token));
    process.stdout.write(pc.green('✓\n'));
  } catch (e) {
    process.stdout.write(pc.red('✗\n'));
    cancel(
      e instanceof GithubUserError
        ? `Invalid token (HTTP ${e.status}). Check that it has the required scopes.`
        : 'Could not reach GitHub to validate the token.',
    );
    process.exit(1);
  }

  setCredential({
    provider: GITHUB_PROVIDER,
    host: GITHUB_HOST,
    kind: 'pat',
    token,
  });
  outro(pc.green(`Logged in as ${pc.bold(`@${login}`)}`));
}

async function loginWithDevice(): Promise<void> {
  const clientId = githubClientId();
  if (!clientId) {
    cancel(
      'Browser login is not configured in this build (no GitHub App client ID).\n' +
        'Set LY_GITHUB_CLIENT_ID, or use `ly auth login --with-token`.',
    );
    process.exit(1);
  }

  try {
    const code = await requestDeviceCode(clientId);
    console.log(
      `Open ${pc.cyan(code.verificationUri)} and enter the code ${pc.bold(code.userCode)}`,
    );
    process.stdout.write(pc.dim('Waiting for approval... '));

    const tokens = await pollForToken(clientId, code);
    const { login } = await fetchUser(tokens.accessToken);
    process.stdout.write(pc.green('✓\n'));

    setCredential({
      provider: GITHUB_PROVIDER,
      host: GITHUB_HOST,
      kind: 'device',
      clientId,
      ...tokens,
    });
    outro(pc.green(`Logged in as ${pc.bold(`@${login}`)}`));
  } catch (e) {
    process.stdout.write(pc.red('✗\n'));
    cancel(
      e instanceof DeviceFlowError
        ? `Login failed: ${e.message}`
        : `Network error: ${(e as Error).message}`,
    );
    process.exit(1);
  }
}

auth
  .command('login', { isDefault: true })
  .description('Log in to GitHub in the browser with a one-time code')
  .option(
    '--with-token',
    'log in with a Personal Access Token instead (read from stdin when piped)',
  )
  .action(async (opts: { withToken?: boolean }) => {
    intro(pc.bold('ly auth login'));
    if (opts.withToken) await loginWithToken();
    else await loginWithDevice();
  });

auth
  .command('logout')
  .description('Remove stored GitHub credentials')
  .action(async () => {
    if (deleteCredential(GITHUB_PROVIDER, GITHUB_HOST)) {
      console.log(pc.green('Logged out.'));
    } else {
      console.log(pc.yellow('No stored credentials found.'));
    }
  });

function formatWhen(ms: number): string {
  const mins = Math.round((ms - Date.now()) / 60_000);
  if (mins < 60) return `in ${mins}m`;
  if (mins < 48 * 60) return `in ${Math.round(mins / 60)}h`;
  return `on ${new Date(ms).toLocaleDateString()}`;
}

/** One line naming the credential type and any expiry, for `ly auth status`. */
export function describeCredential(cred: Credential): string {
  if (cred.kind === 'pat') return 'Personal Access Token';
  const parts = ['GitHub App login (device flow)'];
  if (cred.expiresAt !== undefined) {
    parts.push(`token expires ${formatWhen(cred.expiresAt)}`);
  }
  if (cred.refreshTokenExpiresAt !== undefined) {
    parts.push(
      `renews automatically until ${formatWhen(cred.refreshTokenExpiresAt)}`,
    );
  }
  return parts.join(', ');
}

auth
  .command('status')
  .description('Show current login status')
  .action(async () => {
    if (!getCredential(GITHUB_PROVIDER, GITHUB_HOST)) {
      console.log(pc.yellow('Not logged in. Run `ly auth login`.'));
      return;
    }

    let token: string;
    try {
      token = await resolveToken();
    } catch (e) {
      console.log(pc.red(e instanceof LyError ? e.message : String(e)));
      return;
    }
    // Re-read: resolveToken may have renewed and saved a new expiry.
    const cred = getCredential(GITHUB_PROVIDER, GITHUB_HOST);
    if (!cred) {
      console.log(pc.yellow('Not logged in. Run `ly auth login`.'));
      return;
    }
    const kind = pc.dim(`${GITHUB_HOST} · ${describeCredential(cred)}`);

    try {
      const { login } = await fetchUser(token);
      console.log(pc.green(`Logged in as ${pc.bold(`@${login}`)}`));
      console.log(kind);
    } catch (e) {
      if (e instanceof GithubUserError) {
        console.log(
          pc.red(
            `Credential stored but invalid (HTTP ${e.status}). Run \`ly auth login\` again.`,
          ),
        );
      } else {
        console.log(pc.yellow('Credential stored but could not reach GitHub.'));
      }
      console.log(kind);
    }
  });

auth
  .command('switch <profile>')
  .description('Switch profiles (reserved for multi-account support)')
  .action(() => {
    console.log(pc.yellow('Multi-profile support is not yet implemented.'));
  });
