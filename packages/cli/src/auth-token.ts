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
  type TokenSet,
} from './providers/github.ts';
import { LyError } from './store.ts';

// Renew this long before expiry so a token can't lapse mid-submit.
const REFRESH_MARGIN_MS = 5 * 60 * 1000;

const LOGIN_HINT = 'Run `ly auth login` to authenticate with GitHub.';
const expired = () =>
  new LyError(`Your GitHub login has expired. ${LOGIN_HINT}`);

/** The credential's token if it can be used now without renewing. */
function usableToken(
  cred: Credential | undefined,
  now: number,
): string | undefined {
  if (!cred) return undefined;
  if (cred.kind === 'pat') return cred.token;
  if (
    cred.expiresAt === undefined ||
    cred.expiresAt - REFRESH_MARGIN_MS > now
  ) {
    return cred.accessToken;
  }
  return undefined;
}

/** Whether the stored credential is still the one this process started renewing. */
function isSameGeneration(
  stored: Credential | undefined,
  renewing: DeviceCredential,
): boolean {
  return (
    stored?.kind === 'device' && stored.refreshToken === renewing.refreshToken
  );
}

/** Whether an expiring credential can no longer be renewed and needs a new login. */
export function needsLogin(cred: Credential, now = Date.now()): boolean {
  if (usableToken(cred, now) !== undefined || cred.kind === 'pat') return false;
  if (!cred.refreshToken) return true;
  return (
    cred.refreshTokenExpiresAt !== undefined &&
    cred.refreshTokenExpiresAt <= now
  );
}

/** After the stored credential changed under us, use whatever is there now. */
function useCurrent(cred: DeviceCredential, now: number): string {
  const latest = getCredential(cred.provider, cred.host);
  if (!latest) throw new LyError(`Not logged in. ${LOGIN_HINT}`);
  const token = usableToken(latest, now);
  if (token === undefined) throw expired();
  return token;
}

async function renew(
  cred: DeviceCredential,
  now: () => number,
): Promise<string> {
  const clientId = cred.clientId ?? githubClientId();
  if (!clientId || !cred.refreshToken) throw expired();

  let tokens: TokenSet;
  try {
    tokens = await refreshAccessToken(clientId, cred.refreshToken, now);
  } catch (e) {
    if (e instanceof DeviceFlowError && e.code !== 'http_error') {
      // Another ly process may have rotated the pair first; use what it saved.
      const latest = getCredential(cred.provider, cred.host);
      if (!isSameGeneration(latest, cred)) return useCurrent(cred, now());
      throw expired();
    }
    throw e;
  }

  // A logout or new login that finished while we waited wins over this renewal.
  if (!isSameGeneration(getCredential(cred.provider, cred.host), cred)) {
    return useCurrent(cred, now());
  }
  // GitHub rotates the refresh token too; save the new pair together.
  setCredential({ ...cred, clientId, ...tokens });
  return tokens.accessToken;
}

/** Returns a usable GitHub token, renewing a device-flow token if it is about to expire. */
export async function resolveToken(
  now: () => number = Date.now,
): Promise<string> {
  const cred = getCredential(GITHUB_PROVIDER, GITHUB_HOST);
  if (!cred) throw new LyError(`Not logged in. ${LOGIN_HINT}`);

  const token = usableToken(cred, now());
  if (token !== undefined) return token;
  if (cred.kind === 'pat' || needsLogin(cred, now())) throw expired();
  return renew(cred, now);
}
