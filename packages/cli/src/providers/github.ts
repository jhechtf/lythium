import { fetch } from 'undici';

// GitHub-specific login details. The generic flow lives in auth.ts / auth-token.ts.

export const GITHUB_PROVIDER = 'github';
export const GITHUB_HOST = 'github.com';
const OAUTH_BASE = `https://${GITHUB_HOST}/login`;
export const GITHUB_API = 'https://api.github.com';
const USER_AGENT = 'lythium-cli';

// The GitHub App's public client ID (not a secret). Override for a dev App.
const DEFAULT_CLIENT_ID = 'Iv23lim0wpS4ANJFNXBH';

export function githubClientId(): string | undefined {
  return process.env.LY_GITHUB_CLIENT_ID || DEFAULT_CLIENT_ID || undefined;
}

export class DeviceFlowError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'DeviceFlowError';
  }
}

export interface DeviceCode {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

export interface TokenSet {
  accessToken: string;
  // Absolute epoch ms. Absent when the App has token expiration off.
  expiresAt?: number;
  refreshToken?: string;
  refreshTokenExpiresAt?: number;
}

interface OAuthTokenResponse {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
  error?: string;
  error_description?: string;
  interval?: number;
}

async function postForm(
  url: string,
  params: Record<string, string>,
): Promise<OAuthTokenResponse & Record<string, unknown>> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': USER_AGENT,
    },
    body: new URLSearchParams(params).toString(),
  });
  if (!res.ok) {
    throw new DeviceFlowError(
      `GitHub returned HTTP ${res.status}`,
      'http_error',
    );
  }
  return (await res.json()) as OAuthTokenResponse & Record<string, unknown>;
}

function toTokenSet(body: OAuthTokenResponse, now: number): TokenSet {
  if (!body.access_token) {
    throw new DeviceFlowError('GitHub response had no access token', 'invalid');
  }
  return {
    accessToken: body.access_token,
    expiresAt: body.expires_in ? now + body.expires_in * 1000 : undefined,
    refreshToken: body.refresh_token,
    refreshTokenExpiresAt: body.refresh_token_expires_in
      ? now + body.refresh_token_expires_in * 1000
      : undefined,
  };
}

export async function requestDeviceCode(clientId: string): Promise<DeviceCode> {
  const body = await postForm(`${OAUTH_BASE}/device/code`, {
    client_id: clientId,
  });
  if (body.error) {
    throw new DeviceFlowError(body.error_description ?? body.error, body.error);
  }
  return {
    deviceCode: body.device_code as string,
    userCode: body.user_code as string,
    verificationUri: body.verification_uri as string,
    expiresIn: body.expires_in as number,
    interval: (body.interval as number | undefined) ?? 5,
  };
}

export interface PollOptions {
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Polls the token endpoint until the user approves, denies, or the code expires. */
export async function pollForToken(
  clientId: string,
  code: DeviceCode,
  { sleep = defaultSleep, now = Date.now }: PollOptions = {},
): Promise<TokenSet> {
  let interval = code.interval;
  const deadline = now() + code.expiresIn * 1000;

  while (now() < deadline) {
    // Never sleep past the deadline, and don't poll once it has passed.
    await sleep(Math.min(interval * 1000, deadline - now()));
    if (now() >= deadline) break;
    const body = await postForm(`${OAUTH_BASE}/oauth/access_token`, {
      client_id: clientId,
      device_code: code.deviceCode,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    });

    switch (body.error) {
      case undefined:
        return toTokenSet(body, now());
      case 'authorization_pending':
        continue;
      case 'slow_down':
        // GitHub sends the new required interval; fall back to +5s per RFC 8628.
        interval = body.interval ?? interval + 5;
        continue;
      case 'expired_token':
        throw new DeviceFlowError(
          'The code expired before it was approved.',
          body.error,
        );
      case 'access_denied':
        throw new DeviceFlowError('Authorization was denied.', body.error);
      default:
        throw new DeviceFlowError(
          body.error_description ?? body.error,
          body.error,
        );
    }
  }
  throw new DeviceFlowError(
    'The code expired before it was approved.',
    'expired_token',
  );
}

/** Exchanges a refresh token for a new pair. GitHub rotates both tokens. */
export async function refreshAccessToken(
  clientId: string,
  refreshToken: string,
  now: () => number = Date.now,
): Promise<TokenSet> {
  const body = await postForm(`${OAUTH_BASE}/oauth/access_token`, {
    client_id: clientId,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
  if (body.error) {
    throw new DeviceFlowError(body.error_description ?? body.error, body.error);
  }
  return toTokenSet(body, now());
}

export class GithubUserError extends Error {
  constructor(readonly status: number) {
    super(`GitHub returned HTTP ${status}`);
    this.name = 'GithubUserError';
  }
}

export async function fetchUser(token: string): Promise<{ login: string }> {
  const res = await fetch(`${GITHUB_API}/user`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': USER_AGENT,
    },
  });
  if (!res.ok) throw new GithubUserError(res.status);
  return (await res.json()) as { login: string };
}
