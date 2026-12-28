import { RuntimeMode } from './model';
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

export interface ChatTurn {
  id: string;
  role: 'user' | 'agent' | 'status' | 'tool' | 'error';
  text: string;
}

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

export function interpretA2AEvent(event: SseEvent): ChatTurn[] {
  if (!event.data || event.data === '[DONE]') return [];
  let payload: any;
  try {
    payload = JSON.parse(event.data);
  } catch {
    return [{ id: crypto.randomUUID(), role: 'status', text: event.data }];
  }
  if (payload.error) {
    return [
      {
        id: crypto.randomUUID(),
        role: 'error',
        text: payload.error.message || JSON.stringify(payload.error),
      },
    ];
  }
  const result = payload.result ?? payload;
  const turns: ChatTurn[] = [];
  const state = result.status?.state || result.state || result.task?.status?.state;
  if (state) {
    turns.push({ id: crypto.randomUUID(), role: 'status', text: String(state) });
  }
  const artifact = result.artifact || result.artifactUpdate?.artifact;
  const parts = artifact?.parts || result.parts || result.message?.parts || [];
  const text = parts
    .map((part: any) => part.text || part.data || '')
    .filter(Boolean)
    .join('');
  if (text) turns.push({ id: crypto.randomUUID(), role: 'agent', text });
  const tool =
    result.toolCall ||
    result.status?.message?.metadata?.tool ||
    parts.find((part: any) => part.kind === 'tool' || part.tool)?.tool;
  if (tool) {
    turns.push({
      id: crypto.randomUUID(),
      role: 'tool',
      text: typeof tool === 'string' ? tool : JSON.stringify(tool),
    });
  }
  if (!turns.length && result.kind) {
    turns.push({ id: crypto.randomUUID(), role: 'status', text: String(result.kind) });
  }
  return turns;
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
