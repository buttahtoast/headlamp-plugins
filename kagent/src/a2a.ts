import { ChatEvent, interpretA2APayload } from './chat';
import { RuntimeMode } from './model';
import { HISTORY_PAGE_LIMIT, listTasksFromPayload } from './sessionHistory';
import { readSseStream, SseEvent } from './sse';
import {
  agentCardUrl as runtimeCardUrl,
  agentChatUrl,
  RuntimeClient,
  runtimeHeaders,
} from './transport';

export const A2A_VERSION = '1.0';

export interface AgentCard {
  name?: string;
  description?: string;
  version?: string;
  capabilities?: {
    streaming?: boolean;
    pushNotifications?: boolean;
    extensions?: { uri?: string; description?: string }[];
  };
  skills?: { id?: string; name?: string; description?: string; tags?: string[] }[];
  defaultInputModes?: string[];
  defaultOutputModes?: string[];
  supportedInterfaces?: { url?: string; protocolBinding?: string; protocolVersion?: string }[];
  [key: string]: unknown;
}

export type ChatTurn = ChatEvent;

export class RuntimeHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function agentCardUrl(base: string, namespace: string, name: string) {
  return runtimeCardUrl({
    mode: 'proxy',
    cluster: '',
    namespace,
    name,
    proxyBase: base,
  });
}

export function agentRpcUrl(base: string, namespace: string, name: string) {
  return agentChatUrl({
    mode: 'proxy',
    cluster: '',
    namespace,
    name,
    proxyBase: base,
  });
}

export function runtimeErrorMessage(
  status: number,
  body: string,
  mode: RuntimeMode = 'subresources'
) {
  if (status === 401) return 'The kagent API rejected the Headlamp credentials (401).';
  if (status === 403) return 'The kagent API denied this request (403).';
  if (status === 404) {
    if (mode === 'proxy') {
      return 'The kagent API was not found (404). The same-origin reverse proxy may not be deployed on this Headlamp host.';
    }
    return 'The kagent API was not found (404). The subresources.kagent.dev/v1alpha3 APIService may not be installed in this cluster.';
  }
  if (status === 502 || status === 503 || status === 504)
    return `The kagent API is unavailable (${status}).`;
  return body || `The kagent API returned HTTP ${status}.`;
}

async function kagentFetch(
  url: string,
  token: string | undefined,
  init: RequestInit
): Promise<Response> {
  const headers = new Headers(init.headers);
  for (const [key, value] of Object.entries(runtimeHeaders(token))) headers.set(key, value);
  const response = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });
  return response;
}

function asClient(
  client: RuntimeClient | string,
  namespace?: string,
  name?: string,
  token?: string
): RuntimeClient {
  if (typeof client === 'string') {
    return {
      mode: 'proxy',
      cluster: '',
      namespace: namespace || '',
      name: name || '',
      proxyBase: client,
      token,
    };
  }
  return { ...client, token: client.token ?? token };
}

export async function fetchAgentCard(
  client: RuntimeClient | string,
  namespace: string,
  name: string,
  token?: string,
  signal?: AbortSignal
): Promise<AgentCard> {
  const runtime = asClient(client, namespace, name, token);
  const response = await kagentFetch(runtimeCardUrl(runtime), runtime.token, {
    method: 'GET',
    headers: { Accept: 'application/json', 'A2A-Version': A2A_VERSION },
    signal,
  });
  const text = await response.text();
  if (!response.ok)
    throw new RuntimeHttpError(
      response.status,
      runtimeErrorMessage(response.status, text, runtime.mode)
    );
  return JSON.parse(text) as AgentCard;
}

export function streamingRequest(text: string, contextId?: string) {
  return {
    jsonrpc: '2.0',
    id: crypto.randomUUID(),
    method: 'SendStreamingMessage',
    params: {
      message: {
        messageId: crypto.randomUUID(),
        role: 'ROLE_USER',
        contextId,
        parts: [{ text }],
      },
    },
  };
}

export function listTasksRequest(contextId: string, pageToken?: string) {
  return {
    jsonrpc: '2.0',
    id: crypto.randomUUID(),
    method: 'ListTasks',
    params: {
      contextId,
      includeArtifacts: true,
      pageSize: 50,
      ...(pageToken ? { pageToken } : {}),
    },
  };
}

export function interpretA2AEvent(event: SseEvent): ChatTurn[] {
  if (!event.data || event.data === '[DONE]') return [];
  try {
    return interpretA2APayload(JSON.parse(event.data));
  } catch {
    return [{ id: crypto.randomUUID(), role: 'status', text: event.data }];
  }
}

export async function streamChat(options: {
  client?: RuntimeClient;
  base?: string;
  namespace: string;
  name: string;
  text: string;
  token?: string;
  contextId?: string;
  signal?: AbortSignal;
  onEvent: (turns: ChatTurn[], raw: SseEvent) => void;
}) {
  const runtime = asClient(
    options.client || options.base || '',
    options.namespace,
    options.name,
    options.token
  );
  const payload = streamingRequest(options.text, options.contextId);
  const response = await kagentFetch(agentChatUrl(runtime), runtime.token, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      'A2A-Version': A2A_VERSION,
    },
    body: JSON.stringify(payload),
    signal: options.signal,
  });
  if (!response.ok) {
    const body = await response.text();
    throw new RuntimeHttpError(
      response.status,
      runtimeErrorMessage(response.status, body, runtime.mode)
    );
  }
  if (!response.body) throw new Error('The kagent API returned an empty stream.');
  for await (const event of readSseStream(response.body, options.signal)) {
    options.onEvent(interpretA2AEvent(event), event);
  }
}

export async function listSessionTasks(options: {
  client?: RuntimeClient;
  base?: string;
  namespace: string;
  name: string;
  contextId: string;
  token?: string;
  signal?: AbortSignal;
}): Promise<unknown[]> {
  const runtime = asClient(
    options.client || options.base || '',
    options.namespace,
    options.name,
    options.token
  );
  const tasks: unknown[] = [];
  let pageToken = '';
  for (let page = 0; page < HISTORY_PAGE_LIMIT; page += 1) {
    const response = await kagentFetch(agentChatUrl(runtime), runtime.token, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'A2A-Version': A2A_VERSION,
      },
      body: JSON.stringify(listTasksRequest(options.contextId, pageToken || undefined)),
      signal: options.signal,
    });
    const text = await response.text();
    if (!response.ok) {
      throw new RuntimeHttpError(
        response.status,
        runtimeErrorMessage(response.status, text, runtime.mode)
      );
    }
    let payload: unknown = {};
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      throw new Error('The kagent API returned invalid session history JSON.');
    }
    const listed = listTasksFromPayload(payload);
    tasks.push(...listed.tasks);
    if (!listed.nextPageToken) return tasks;
    if (listed.nextPageToken === pageToken) {
      throw new Error('The kagent API repeated the same page of session history.');
    }
    pageToken = listed.nextPageToken;
  }
  throw new Error('The kagent API offered too many pages of session history.');
}
