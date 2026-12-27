import { readSseStream, SseEvent } from './sse';
import { authorizationHeaders } from './token';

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
  return `${base}/agents/${encodeURIComponent(namespace)}/${encodeURIComponent(
    name
  )}/.well-known/agent-card.json`;
}

export function agentRpcUrl(base: string, namespace: string, name: string) {
  return `${base}/agents/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`;
}

export function runtimeErrorMessage(status: number, body: string) {
  if (status === 401) return 'The kagent API rejected the Headlamp credentials (401).';
  if (status === 403) return 'The kagent API denied this request (403).';
  if (status === 404)
    return 'The kagent API was not found (404). The same-origin /kagent-api proxy may not be deployed on this cluster.';
  if (status === 502 || status === 503 || status === 504)
    return `The kagent API proxy is unavailable (${status}).`;
  return body || `The kagent API returned HTTP ${status}.`;
}

async function kagentFetch(
  url: string,
  token: string | undefined,
  init: RequestInit
): Promise<Response> {
  const headers = new Headers(init.headers);
  for (const [key, value] of Object.entries(authorizationHeaders(token))) headers.set(key, value);
  const response = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });
  return response;
}

export async function fetchAgentCard(
  base: string,
  namespace: string,
  name: string,
  token?: string,
  signal?: AbortSignal
): Promise<AgentCard> {
  const response = await kagentFetch(agentCardUrl(base, namespace, name), token, {
    method: 'GET',
    headers: { Accept: 'application/json', 'A2A-Version': A2A_VERSION },
    signal,
  });
  const text = await response.text();
  if (!response.ok)
    throw new RuntimeHttpError(response.status, runtimeErrorMessage(response.status, text));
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
  base: string;
  namespace: string;
  name: string;
  text: string;
  token?: string;
  contextId?: string;
  signal?: AbortSignal;
  onEvent: (turns: ChatTurn[], raw: SseEvent) => void;
}) {
  const response = await kagentFetch(
    agentRpcUrl(options.base, options.namespace, options.name),
    options.token,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        'A2A-Version': A2A_VERSION,
      },
      body: JSON.stringify(streamingRequest(options.text, options.contextId)),
      signal: options.signal,
    }
  );
  if (!response.ok) {
    const body = await response.text();
    throw new RuntimeHttpError(response.status, runtimeErrorMessage(response.status, body));
  }
  if (!response.body) throw new Error('The kagent API returned an empty stream.');
  for await (const event of readSseStream(response.body, options.signal)) {
    options.onEvent(interpretA2AEvent(event), event);
  }
}
