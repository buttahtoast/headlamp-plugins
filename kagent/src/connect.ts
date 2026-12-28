import { runtimeErrorMessage, RuntimeHttpError } from './a2a';
import { RuntimeMode } from './model';
import { runtimeCallUrl, RuntimeClient, runtimeHeaders, scopedRuntimeBody } from './transport';

export interface ConnectCall {
  service: string;
  method: string;
  body?: Record<string, unknown>;
}

export function connectUrl(base: string, service: string, method: string) {
  return `${base}/api/${service}/${method}`;
}

export async function connectCall<T>(
  client: RuntimeClient | string,
  token: string | undefined,
  call: ConnectCall,
  signal?: AbortSignal
): Promise<T> {
  const runtime: RuntimeClient =
    typeof client === 'string'
      ? {
          mode: 'proxy',
          cluster: '',
          namespace: '',
          name: '',
          proxyBase: client,
          token,
        }
      : { ...client, token: client.token ?? token };
  const headers = runtimeHeaders(runtime.token, {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(runtime.mode === 'proxy' ? { 'Connect-Protocol-Version': '1' } : {}),
  });
  let response: Response;
  try {
    response = await fetch(runtimeCallUrl(runtime, call.service, call.method), {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(scopedRuntimeBody(runtime, call.body)),
      signal,
    });
  } catch (error) {
    if ((error as { name?: string }).name === 'AbortError') throw error;
    throw new Error(unreachableMessage(runtime.mode));
  }
  const text = await response.text();
  if (!response.ok) {
    throw new RuntimeHttpError(
      response.status,
      runtimeErrorMessage(response.status, text, runtime.mode)
    );
  }
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error('The kagent runtime API returned invalid JSON.');
  }
}

function unreachableMessage(mode: RuntimeMode) {
  if (mode === 'proxy') {
    return 'The kagent runtime API could not be reached. Confirm the same-origin reverse proxy path in Settings → Plugins → kagent.';
  }
  return 'The kagent runtime API could not be reached through the Headlamp cluster proxy. Confirm the subresources.kagent.dev/v1alpha3 APIService is installed.';
}

export const services = {
  sessions: 'kagent.api.v1.SessionService',
  tasks: 'kagent.runtime.v1.TaskStoreService',
  memory: 'kagent.runtime.v1.MemoryService',
  schedules: 'kagent.api.v1.ScheduledRunService',
  sandboxes: 'kagent.api.v1.SandboxService',
  checkpoints: 'kagent.api.v1.CheckpointService',
} as const;
