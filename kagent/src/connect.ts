import { runtimeErrorMessage, RuntimeHttpError } from './a2a';
import { authorizationHeaders } from './token';

export interface ConnectCall {
  service: string;
  method: string;
  body?: Record<string, unknown>;
}

export function connectUrl(base: string, service: string, method: string) {
  return `${base}/api/${service}/${method}`;
}

export async function connectCall<T>(
  base: string,
  token: string | undefined,
  call: ConnectCall,
  signal?: AbortSignal
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'Connect-Protocol-Version': '1',
    ...authorizationHeaders(token),
  };
  let response: Response;
  try {
    response = await fetch(connectUrl(base, call.service, call.method), {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(call.body || {}),
      signal,
    });
  } catch (error) {
    if ((error as { name?: string }).name === 'AbortError') throw error;
    throw new Error(
      'The kagent runtime API could not be reached. Confirm the same-origin /kagent-api proxy.'
    );
  }
  const text = await response.text();
  if (!response.ok) {
    throw new RuntimeHttpError(response.status, runtimeErrorMessage(response.status, text));
  }
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error('The kagent runtime API returned invalid JSON.');
  }
}

export const services = {
  sessions: 'kagent.api.v1.SessionService',
  tasks: 'kagent.runtime.v1.TaskStoreService',
  memory: 'kagent.runtime.v1.MemoryService',
  schedules: 'kagent.api.v1.ScheduledRunService',
  sandboxes: 'kagent.api.v1.SandboxService',
  checkpoints: 'kagent.api.v1.CheckpointService',
} as const;
