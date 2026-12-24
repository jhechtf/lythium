import Conf from 'conf';

interface BaseCredential {
  provider: string;
  host: string;
}

export interface PatCredential extends BaseCredential {
  kind: 'pat';
  token: string;
}

export interface DeviceCredential extends BaseCredential {
  kind: 'device';
  // The App that issued the token; renewal must use the same one.
  clientId?: string;
  accessToken: string;
  expiresAt?: number;
  refreshToken?: string;
  refreshTokenExpiresAt?: number;
}

export type Credential = PatCredential | DeviceCredential;

interface ConfigSchema {
  credentials?: Record<string, Credential>;
  // Legacy (pre-LYT-69): a bare github.com PAT. Read as a PAT, dropped on next write.
  githubToken?: string;
}

let config: Conf<ConfigSchema> | undefined;
function store(): Conf<ConfigSchema> {
  config ??= new Conf<ConfigSchema>({
    projectName: 'lythium',
    // Holds access and refresh tokens: owner read/write only. Conf chmods on
    // every write, so an older 0644 file is tightened on its next save.
    configFileMode: 0o600,
  });
  return config;
}

// Keys contain dots (hosts), which Conf reads as paths, so the map is read and
// written whole rather than via `credentials.<key>`.
const keyOf = (provider: string, host: string) => `${provider}:${host}`;

function readAll(): Record<string, Credential> {
  return { ...(store().get('credentials') ?? {}) };
}

export function getCredential(
  provider: string,
  host: string,
): Credential | undefined {
  const found = readAll()[keyOf(provider, host)];
  if (found) return found;

  const legacy = store().get('githubToken');
  if (legacy && provider === 'github' && host === 'github.com') {
    return { provider, host, kind: 'pat', token: legacy };
  }
  return undefined;
}

export function setCredential(credential: Credential): void {
  const all = readAll();
  all[keyOf(credential.provider, credential.host)] = credential;
  store().set('credentials', all);
  if (credential.provider === 'github' && credential.host === 'github.com') {
    store().delete('githubToken');
  }
}

export function deleteCredential(provider: string, host: string): boolean {
  const all = readAll();
  const key = keyOf(provider, host);
  let had = key in all;
  delete all[key];
  store().set('credentials', all);

  if (
    provider === 'github' &&
    host === 'github.com' &&
    store().has('githubToken')
  ) {
    store().delete('githubToken');
    had = true;
  }
  return had;
}
