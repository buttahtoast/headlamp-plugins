/**
 * Headlamp v0.46 stores cluster credentials in HttpOnly cookies. Plugins cannot
 * read those cookies from JavaScript. Utils.auth.getToken() returns a value only
 * when a getToken override is registered, or when a token is still present in
 * local storage from an older session or a custom auth provider.
 *
 * Same-origin /kagent-api requests also send credentials so a reverse proxy can
 * read Headlamp cookies when they are in scope. When a bearer token is readable,
 * it is forwarded as Authorization: Bearer <token>.
 */

export type TokenReader = (cluster: string) => string | undefined | null;

const STORAGE_KEYS = (cluster: string) => [
  `headlamp.authToken.${cluster}`,
  `tokens.${cluster}`,
  cluster,
];

export function readStoredToken(
  cluster: string,
  storage: Pick<Storage, 'getItem'> | undefined = typeof localStorage === 'undefined'
    ? undefined
    : localStorage
): string | undefined {
  if (!storage || !cluster) return undefined;
  for (const key of STORAGE_KEYS(cluster)) {
    const value = storage.getItem(key);
    if (!value) continue;
    try {
      const parsed = JSON.parse(value);
      if (typeof parsed === 'string' && parsed) return parsed;
      if (parsed && typeof parsed === 'object' && typeof parsed.token === 'string')
        return parsed.token;
    } catch {
      if (value.split('.').length >= 2 || value.length > 20) return value;
    }
  }
  try {
    const tokens = JSON.parse(storage.getItem('tokens') || '{}');
    if (typeof tokens?.[cluster] === 'string' && tokens[cluster]) return tokens[cluster];
  } catch {
    /* ignore malformed token maps */
  }
  return undefined;
}

export function resolveClusterToken(
  cluster: string,
  getToken?: TokenReader,
  storage?: Pick<Storage, 'getItem'>
): string | undefined {
  const fromApi = getToken?.(cluster);
  if (typeof fromApi === 'string' && fromApi.trim()) return fromApi.trim();
  return readStoredToken(cluster, storage);
}

export function authorizationHeaders(token?: string): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}
