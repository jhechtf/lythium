import {
  type Credential,
  type DeviceCredential,
  getCredential,
  setCredential,
} from './credentials.ts';
import {
  DeviceFlowError,
  GITHUB_HOST,
  GITHUB_PROVIDER,
  githubClientId,
  refreshAccessToken,
} from './providers/github.ts';
import { LyError } from './store.ts';

// Renew this long before expiry so a token can't lapse mid-submit.
const REFRESH_MARGIN_MS = 5 * 60 * 1000;

const LOGIN_HINT = 'Run `ly auth login` to authenticate with GitHub.';

/** Whether an expiring credential can no longer be renewed and needs a new login. */
export function needsLogin(cred: Credential, now = Date.now()): boolean {
  if (cred.kind === 'pat' || cred.expiresAt === undefined) return false;
  if (cred.expiresAt - REFRESH_MARGIN_MS > now) return false;
  if (!cred.refreshToken) return true;
  return (
    cred.refreshTokenExpiresAt !== undefined &&
    cred.refreshTokenExpiresAt <= now
  );
}

async function renew(
  cred: DeviceCredential,
  now: () => number,
): Promise<DeviceCredential> {
  const clientId = githubClientId();
  if (!clientId || !cred.refreshToken) {
    throw new LyError(`Your GitHub login has expired. ${LOGIN_HINT}`);
  }
  try {
    const tokens = await refreshAccessToken(clientId, cred.refreshToken, now);
    // GitHub rotates the refresh token too; save the new pair together.
    const next: DeviceCredential = { ...cred, ...tokens };
    setCredential(next);
    return next;
  } catch (e) {
    if (e instanceof DeviceFlowError && e.code !== 'http_error') {
      throw new LyError(`Your GitHub login has expired. ${LOGIN_HINT}`);
    }
    throw e;
  }
}

/** Returns a usable GitHub token, renewing a device-flow token if it is about to expire. */
export async function resolveToken(
  now: () => number = Date.now,
): Promise<string> {
  const cred = getCredential(GITHUB_PROVIDER, GITHUB_HOST);
  if (!cred) throw new LyError(`Not logged in. ${LOGIN_HINT}`);
  if (cred.kind === 'pat') return cred.token;

  if (
    cred.expiresAt === undefined ||
    cred.expiresAt - REFRESH_MARGIN_MS > now()
  ) {
    return cred.accessToken;
  }
  if (needsLogin(cred, now())) {
    throw new LyError(`Your GitHub login has expired. ${LOGIN_HINT}`);
  }
  return (await renew(cred, now)).accessToken;
}
