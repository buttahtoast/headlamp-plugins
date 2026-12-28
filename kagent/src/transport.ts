import {
  DEFAULT_PROXY_BASE,
  DEFAULT_RUNTIME_MODE,
  normalizeProxyBase,
  normalizeRuntimeMode,
  RuntimeMode,
  SUBRESOURCES_GROUP,
  SUBRESOURCES_VERSION,
} from './model';
import { authorizationHeaders } from './token';

export const SUBRESOURCES = {
  card: 'card',
  chat: 'chat',
  sessions: 'sessions',
  tasks: 'tasks',
  memories: 'memories',
  scheduledruns: 'scheduledruns',
  sandboxes: 'sandboxes',
  checkpoints: 'checkpoints',
} as const;

export type SubresourceName = (typeof SUBRESOURCES)[keyof typeof SUBRESOURCES];

export const SERVICE_SUBRESOURCE: Record<string, SubresourceName> = {
  'kagent.api.v1.SessionService': SUBRESOURCES.sessions,
  'kagent.runtime.v1.TaskStoreService': SUBRESOURCES.tasks,
  'kagent.runtime.v1.MemoryService': SUBRESOURCES.memories,
  'kagent.api.v1.ScheduledRunService': SUBRESOURCES.scheduledruns,
  'kagent.api.v1.SandboxService': SUBRESOURCES.sandboxes,
  'kagent.runtime.v1.SandboxService': SUBRESOURCES.sandboxes,
  'kagent.api.v1.CheckpointService': SUBRESOURCES.checkpoints,
};

const FORBIDDEN_USER_KEYS = new Set(['user_id', 'userId']);

export interface RuntimeClient {
  mode: RuntimeMode;
  cluster: string;
  namespace: string;
  name: string;
  proxyBase?: string;
  token?: string;
  appUrl?: string;
}

export function resolveHeadlampAppUrl(explicit?: string): string {
  if (explicit !== undefined) return explicit.replace(/\/+$/, '');
  if (typeof window === 'undefined') return '';
  const injected = window as Window & {
    headlampBackendPort?: number;
    headlampBaseUrl?: string;
  };
  let origin = window.location?.origin || '';
  if (injected.headlampBackendPort) {
    origin = `http://127.0.0.1:${injected.headlampBackendPort}`;
  }
  let base = typeof injected.headlampBaseUrl === 'string' ? injected.headlampBaseUrl : '';
  if (base === './' || base === '.' || base === '/') base = '';
  return `${origin}${base}`.replace(/\/+$/, '');
}

export function clusterProxyPrefix(cluster: string, appUrl?: string) {
  return `${resolveHeadlampAppUrl(appUrl)}/clusters/${encodeURIComponent(cluster)}`;
}

export function agentApiPath(namespace: string, name: string) {
  return `/apis/${SUBRESOURCES_GROUP}/${SUBRESOURCES_VERSION}/namespaces/${encodeURIComponent(
    namespace
  )}/agents/${encodeURIComponent(name)}`;
}

export function subresourceUrl(
  client: Pick<RuntimeClient, 'cluster' | 'namespace' | 'name' | 'appUrl'>,
  subresource: SubresourceName,
  method?: string
) {
  const query = method ? `?method=${encodeURIComponent(method)}` : '';
  return `${clusterProxyPrefix(client.cluster, client.appUrl)}${agentApiPath(
    client.namespace,
    client.name
  )}/${subresource}${query}`;
}

export function proxyAgentCardUrl(base: string, namespace: string, name: string) {
  return `${normalizeProxyBase(base)}/agents/${encodeURIComponent(namespace)}/${encodeURIComponent(
    name
  )}/.well-known/agent-card.json`;
}

export function proxyAgentRpcUrl(base: string, namespace: string, name: string) {
  return `${normalizeProxyBase(base)}/agents/${encodeURIComponent(namespace)}/${encodeURIComponent(
    name
  )}`;
}

export function proxyConnectUrl(base: string, service: string, method: string) {
  return `${normalizeProxyBase(base)}/api/${service}/${method}`;
}

export function agentCardUrl(client: RuntimeClient) {
  if (normalizeRuntimeMode(client.mode) === 'proxy') {
    return proxyAgentCardUrl(client.proxyBase || DEFAULT_PROXY_BASE, client.namespace, client.name);
  }
  return subresourceUrl(client, SUBRESOURCES.card);
}

export function agentChatUrl(client: RuntimeClient) {
  if (normalizeRuntimeMode(client.mode) === 'proxy') {
    return proxyAgentRpcUrl(client.proxyBase || DEFAULT_PROXY_BASE, client.namespace, client.name);
  }
  return subresourceUrl(client, SUBRESOURCES.chat);
}

export function runtimeCallUrl(client: RuntimeClient, service: string, method: string) {
  if (normalizeRuntimeMode(client.mode) === 'proxy') {
    return proxyConnectUrl(client.proxyBase || DEFAULT_PROXY_BASE, service, method);
  }
  const subresource = SERVICE_SUBRESOURCE[service];
  if (!subresource) throw new Error(`Unknown kagent runtime service ${service}.`);
  return subresourceUrl(client, subresource, method);
}

export function discoveryUrl(cluster: string, appUrl?: string) {
  return `${clusterProxyPrefix(
    cluster,
    appUrl
  )}/apis/${SUBRESOURCES_GROUP}/${SUBRESOURCES_VERSION}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function containsClientUserId(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsClientUserId);
  if (!isPlainObject(value)) return false;
  for (const [key, nested] of Object.entries(value)) {
    if (FORBIDDEN_USER_KEYS.has(key)) return true;
    if (containsClientUserId(nested)) return true;
  }
  return false;
}

export function stripClientUserId<T>(value: T): T {
  if (Array.isArray(value)) return value.map(item => stripClientUserId(item)) as T;
  if (!isPlainObject(value)) return value;
  const next: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value)) {
    if (FORBIDDEN_USER_KEYS.has(key)) continue;
    next[key] = stripClientUserId(nested);
  }
  return next as T;
}

export function scopedRuntimeBody(
  client: RuntimeClient,
  body?: Record<string, unknown>
): Record<string, unknown> {
  const cleaned = stripClientUserId(body || {});
  if (normalizeRuntimeMode(client.mode) !== 'subresources') return cleaned;
  const next = { ...cleaned };
  delete next.agent;
  delete next.agentName;
  delete next.agentRef;
  delete next.namespace;
  return next;
}

function headlampBackendHeaders(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const token =
    (window as Window & { headlampBackendToken?: string }).headlampBackendToken ||
    (typeof process !== 'undefined'
      ? (process.env?.REACT_APP_HEADLAMP_BACKEND_TOKEN as string | undefined)
      : undefined);
  return token ? { 'X-HEADLAMP_BACKEND-TOKEN': token } : {};
}

export function runtimeHeaders(
  token: string | undefined,
  extra?: Record<string, string>
): Record<string, string> {
  return {
    ...headlampBackendHeaders(),
    ...authorizationHeaders(token),
    ...extra,
  };
}

export async function probeSubresourcesApi(
  cluster: string,
  token?: string,
  appUrl?: string,
  signal?: AbortSignal
): Promise<{ available: boolean; status?: number }> {
  try {
    const response = await fetch(discoveryUrl(cluster, appUrl), {
      method: 'GET',
      headers: runtimeHeaders(token, { Accept: 'application/json' }),
      credentials: 'include',
      signal,
    });
    if (response.ok) return { available: true, status: response.status };
    return { available: false, status: response.status };
  } catch {
    return { available: false };
  }
}

export { DEFAULT_RUNTIME_MODE };
