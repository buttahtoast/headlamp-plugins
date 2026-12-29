import { Utils } from '@kinvolk/headlamp-plugin/lib';
import { generatePath } from 'react-router-dom';

export type TaskStatusLabel =
  | 'Submitted'
  | 'Working'
  | 'Completed'
  | 'Failed'
  | 'Canceled'
  | 'Rejected'
  | 'Input required'
  | 'Auth required';

export interface ToolCallView {
  id: string;
  name: string;
  status: string;
  payload: unknown;
}

export interface ArtifactBuffer {
  id: string;
  text: string;
}

export interface ConversationTurn {
  id: string;
  userText: string;
  agentText: string;
  status?: TaskStatusLabel;
  tools: ToolCallView[];
  artifacts: ArtifactBuffer[];
  error?: string;
  streaming?: boolean;
  contextId?: string;
}

export interface ChatEvent {
  id: string;
  role: 'user' | 'agent' | 'status' | 'tool' | 'error';
  text: string;
  status?: TaskStatusLabel;
  tool?: ToolCallView;
  append?: boolean;
  artifactId?: string;
  contextId?: string;
}

const STATUS_MAP: Record<string, TaskStatusLabel> = {
  TASK_STATE_SUBMITTED: 'Submitted',
  SUBMITTED: 'Submitted',
  TASK_STATE_WORKING: 'Working',
  WORKING: 'Working',
  TASK_STATE_COMPLETED: 'Completed',
  COMPLETED: 'Completed',
  TASK_STATE_FAILED: 'Failed',
  FAILED: 'Failed',
  TASK_STATE_CANCELED: 'Canceled',
  TASK_STATE_CANCELLED: 'Canceled',
  CANCELED: 'Canceled',
  CANCELLED: 'Canceled',
  TASK_STATE_REJECTED: 'Rejected',
  REJECTED: 'Rejected',
  TASK_STATE_INPUT_REQUIRED: 'Input required',
  INPUT_REQUIRED: 'Input required',
  TASK_STATE_AUTH_REQUIRED: 'Auth required',
  AUTH_REQUIRED: 'Auth required',
};

const TERMINAL_STATUSES: TaskStatusLabel[] = [
  'Completed',
  'Failed',
  'Canceled',
  'Rejected',
  'Input required',
  'Auth required',
];

export function mapTaskStatus(state?: string): TaskStatusLabel | undefined {
  if (!state) return undefined;
  const key = state
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  return STATUS_MAP[key] || STATUS_MAP[key.replace(/^TASK_STATE_/, '')];
}

export function statusColor(
  status?: TaskStatusLabel
): 'default' | 'info' | 'success' | 'error' | 'warning' {
  if (status === 'Completed') return 'success';
  if (status === 'Failed' || status === 'Rejected') return 'error';
  if (status === 'Canceled' || status === 'Input required' || status === 'Auth required') {
    return 'warning';
  }
  if (status === 'Working' || status === 'Submitted') return 'info';
  return 'default';
}

export function statusIsProminent(status?: TaskStatusLabel) {
  return Boolean(status && status !== 'Completed');
}

export function chatSessionKey(cluster: string, namespace: string, name: string) {
  return `kagent-session:${cluster}:${namespace}/${name}`;
}

export function readChatSession(cluster: string, namespace: string, name: string) {
  try {
    return localStorage.getItem(chatSessionKey(cluster, namespace, name)) || undefined;
  } catch {
    return undefined;
  }
}

export function writeChatSession(
  cluster: string,
  namespace: string,
  name: string,
  sessionId: string
) {
  localStorage.setItem(chatSessionKey(cluster, namespace, name), sessionId);
}

export function clearChatSession(cluster: string, namespace: string, name: string) {
  localStorage.removeItem(chatSessionKey(cluster, namespace, name));
}

export function agentTabKey(cluster: string, namespace: string, name: string) {
  return `kagent-tab:${cluster}:${namespace}/${name}`;
}

export function readAgentTab(cluster: string, namespace: string, name: string) {
  try {
    return localStorage.getItem(agentTabKey(cluster, namespace, name)) || undefined;
  } catch {
    return undefined;
  }
}

export function writeAgentTab(cluster: string, namespace: string, name: string, tab: string) {
  localStorage.setItem(agentTabKey(cluster, namespace, name), tab);
}

export function lastChatAgentKey(cluster: string) {
  return `kagent-chat-agent:${cluster}`;
}

export function readLastChatAgent(
  cluster: string
): { namespace: string; name: string } | undefined {
  try {
    const raw = localStorage.getItem(lastChatAgentKey(cluster));
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { namespace?: unknown; name?: unknown };
    if (
      typeof parsed.namespace === 'string' &&
      parsed.namespace &&
      typeof parsed.name === 'string' &&
      parsed.name
    ) {
      return { namespace: parsed.namespace, name: parsed.name };
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function writeLastChatAgent(cluster: string, namespace: string, name: string) {
  localStorage.setItem(lastChatAgentKey(cluster), JSON.stringify({ namespace, name }));
}

export function chatPagePath(namespace?: string, name?: string, sessionId?: string) {
  const params = new URLSearchParams();
  if (namespace) params.set('namespace', namespace);
  if (name) params.set('name', name);
  if (sessionId) params.set('session', sessionId);
  const query = params.toString();
  return query ? `/kagent/chat?${query}` : '/kagent/chat';
}

function splitPathQuery(path: string) {
  const index = path.indexOf('?');
  if (index < 0) return { pathname: path, search: '' };
  return { pathname: path.slice(0, index), search: path.slice(index) };
}

function stripClusterPrefix(pathname: string, cluster: string) {
  const prefixes = [`/c/${cluster}`, `/c/${encodeURIComponent(cluster)}`];
  for (const prefix of prefixes) {
    if (pathname === prefix) return '/';
    if (pathname.startsWith(`${prefix}/`)) return pathname.slice(prefix.length);
  }
  return pathname;
}

/** Build a Headlamp cluster URL without encoding the cluster name into the path. */
export function clusterRoutePath(cluster: string, path: string) {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const { pathname, search } = splitPathQuery(normalized);
  const pluginPath = stripClusterPrefix(pathname, cluster);
  return `${generatePath(Utils.getClusterPrefixedPath(pluginPath), { cluster })}${search}`;
}

export function chatPageHref(
  cluster: string,
  namespace?: string,
  name?: string,
  sessionId?: string
) {
  return clusterRoutePath(cluster, chatPagePath(namespace, name, sessionId));
}

export function toolStatusLabel(status?: string): string {
  if (!status) return 'Running';
  const key = status.trim().toLowerCase();
  if (key === 'completed' || key === 'success' || key === 'succeeded') return 'Completed';
  if (key === 'failed' || key === 'error') return 'Failed';
  if (key === 'running' || key === 'working' || key === 'pending') return 'Running';
  return status;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function metadataType(metadata: unknown): string {
  if (!isRecord(metadata)) return '';
  const value =
    metadata.adk_type ||
    metadata.kagent_type ||
    metadata.type ||
    metadata['kagent.dev/type'] ||
    Object.entries(metadata).find(
      ([key]) =>
        key.endsWith('/type') || key.endsWith('.type') || key.endsWith('_type') || key === 'type'
    )?.[1];
  return typeof value === 'string' ? value : '';
}

function partContent(part: Record<string, unknown>): unknown {
  if (isRecord(part.content) && 'value' in part.content) return part.content.value;
  if ('data' in part) return part.data;
  return undefined;
}

function partText(part: unknown): string {
  if (!isRecord(part)) return '';
  if (typeof part.text === 'string') return part.text;
  const content = partContent(part);
  return typeof content === 'string' ? content : '';
}

function asTool(
  part: unknown,
  fallbackStatus = 'running',
  force = false
): ToolCallView | undefined {
  if (!isRecord(part)) return undefined;
  const content = partContent(part);
  const data = isRecord(content) ? content : isRecord(part.data) ? part.data : part;
  const type = metadataType(part.metadata) || metadataType(data.metadata);
  const looksLikeCall =
    force ||
    type === 'function_call' ||
    type === 'function_response' ||
    Boolean(part.tool) ||
    Boolean(part.toolCall) ||
    Boolean(
      data.name && (data.args || data.arguments || data.response || data.result || data.status)
    );
  if (!looksLikeCall) return undefined;
  const source = isRecord(part.tool) ? part.tool : isRecord(part.toolCall) ? part.toolCall : data;
  const name =
    (typeof source.name === 'string' && source.name) ||
    (typeof source.tool === 'string' && source.tool) ||
    'tool';
  const id =
    (typeof source.id === 'string' && source.id) ||
    (typeof source.call_id === 'string' && source.call_id) ||
    name;
  const status =
    type === 'function_response' || source.response || source.result
      ? 'completed'
      : typeof source.status === 'string'
      ? source.status
      : fallbackStatus;
  return { id, name, status, payload: source };
}

export function unwrapA2AResult(payload: unknown): Record<string, unknown> {
  if (!isRecord(payload)) return {};
  const result = isRecord(payload.result) ? payload.result : payload;
  if (isRecord(result.statusUpdate)) return result.statusUpdate;
  if (isRecord(result.status_update)) return result.status_update;
  if (isRecord(result.artifactUpdate)) return result.artifactUpdate;
  if (isRecord(result.artifact_update)) return result.artifact_update;
  if (isRecord(result.task)) return result.task;
  if (isRecord(result.message)) return result.message;
  return result;
}

function collectParts(result: Record<string, unknown>): unknown[] {
  const artifact = isRecord(result.artifact)
    ? result.artifact
    : isRecord(result.artifactUpdate) && isRecord(result.artifactUpdate.artifact)
    ? result.artifactUpdate.artifact
    : undefined;
  const status = isRecord(result.status) ? result.status : undefined;
  const message = isRecord(result.message)
    ? result.message
    : status && isRecord(status.message)
    ? status.message
    : undefined;
  const lists = [
    artifact?.parts,
    result.parts,
    message?.parts,
    ...(Array.isArray(result.artifacts)
      ? result.artifacts.map(item => (isRecord(item) ? item.parts : undefined))
      : []),
  ];
  return lists.flatMap(list => (Array.isArray(list) ? list : []));
}

function readContextId(
  payload: Record<string, unknown>,
  result: Record<string, unknown>
): string | undefined {
  const nested = isRecord(payload.result) ? payload.result : payload;
  const candidates = [
    result.contextId,
    result.context_id,
    nested.contextId,
    nested.context_id,
    isRecord(result.status) ? result.status.contextId : undefined,
    isRecord(nested.task) ? nested.task.contextId : undefined,
  ];
  return candidates.find((value): value is string => typeof value === 'string' && Boolean(value));
}

export function interpretA2APayload(payload: unknown): ChatEvent[] {
  if (!isRecord(payload)) return [];
  if (payload.error) {
    const error = isRecord(payload.error) ? payload.error : { message: String(payload.error) };
    return [
      {
        id: crypto.randomUUID(),
        role: 'error',
        text: typeof error.message === 'string' ? error.message : JSON.stringify(error),
      },
    ];
  }

  const result = unwrapA2AResult(payload);
  const events: ChatEvent[] = [];
  const contextId = readContextId(payload, result);
  const rawState =
    (isRecord(result.status) && typeof result.status.state === 'string' && result.status.state) ||
    (typeof result.state === 'string' && result.state) ||
    (isRecord(result.task) &&
      isRecord(result.task.status) &&
      typeof result.task.status.state === 'string' &&
      result.task.status.state) ||
    undefined;
  const status = mapTaskStatus(rawState);
  if (status) {
    events.push({
      id: crypto.randomUUID(),
      role: 'status',
      text: status,
      status,
      contextId,
    });
  }

  const artifact = isRecord(result.artifact) ? result.artifact : undefined;
  const artifactId =
    (artifact && typeof artifact.artifactId === 'string' && artifact.artifactId) ||
    (artifact && typeof artifact.artifact_id === 'string' && artifact.artifact_id) ||
    undefined;
  const parts = collectParts(result);
  const text = parts.map(partText).filter(Boolean).join('');
  if (text) {
    events.push({
      id: crypto.randomUUID(),
      role: 'agent',
      text,
      append: result.append === true,
      artifactId,
      contextId,
    });
  }

  const tools = [
    asTool(result.toolCall, 'running', true),
    asTool(result.tool, 'running', true),
    ...parts.map(part => asTool(part)),
  ].filter((tool): tool is ToolCallView => Boolean(tool));
  for (const tool of tools) {
    events.push({
      id: crypto.randomUUID(),
      role: 'tool',
      text: tool.name,
      tool,
      contextId,
    });
  }

  if (!events.length && typeof result.kind === 'string') {
    const mapped = mapTaskStatus(result.kind);
    events.push({
      id: crypto.randomUUID(),
      role: 'status',
      text: mapped || result.kind,
      status: mapped,
      contextId,
    });
  }
  if (!events.length && contextId) {
    events.push({
      id: crypto.randomUUID(),
      role: 'status',
      text: '',
      contextId,
    });
  }
  return events;
}

export function startConversationTurn(userText: string): ConversationTurn {
  return {
    id: crypto.randomUUID(),
    userText,
    agentText: '',
    status: 'Submitted',
    tools: [],
    artifacts: [],
    streaming: true,
  };
}

function rebuildAgentText(turn: ConversationTurn) {
  turn.agentText = turn.artifacts.map(item => item.text).join('');
}

export function applyChatEvents(
  conversation: ConversationTurn[],
  events: ChatEvent[]
): ConversationTurn[] {
  if (!conversation.length) return conversation;
  const next = conversation.map(turn => ({
    ...turn,
    tools: [...turn.tools],
    artifacts: turn.artifacts.map(item => ({ ...item })),
  }));
  const current = next[next.length - 1];
  for (const event of events) {
    if (event.contextId) current.contextId = event.contextId;
    if (event.role === 'status' && event.status) {
      current.status = event.status;
      if (TERMINAL_STATUSES.includes(event.status)) current.streaming = false;
    } else if (event.role === 'agent') {
      const artifactId = event.artifactId || 'reply';
      const existing = current.artifacts.find(item => item.id === artifactId);
      if (existing) existing.text = event.append ? existing.text + event.text : event.text;
      else current.artifacts.push({ id: artifactId, text: event.text });
      rebuildAgentText(current);
    } else if (event.role === 'tool' && event.tool) {
      const index = current.tools.findIndex(tool => tool.id === event.tool!.id);
      if (index >= 0) current.tools[index] = { ...current.tools[index], ...event.tool };
      else current.tools.push(event.tool);
    } else if (event.role === 'error') {
      current.error = event.text;
      current.status = 'Failed';
      current.streaming = false;
    }
  }
  return next;
}

export function finishConversationTurn(
  conversation: ConversationTurn[],
  status: TaskStatusLabel = 'Completed'
): ConversationTurn[] {
  if (!conversation.length) return conversation;
  return conversation.map((turn, index) =>
    index === conversation.length - 1
      ? {
          ...turn,
          streaming: false,
          status: turn.status && TERMINAL_STATUSES.includes(turn.status) ? turn.status : status,
        }
      : turn
  );
}

export function conversationContextId(events: ChatEvent[]): string | undefined {
  return events.map(event => event.contextId).find(Boolean);
}
