import { ConversationTurn, mapTaskStatus, TaskStatusLabel, ToolCallView } from './chat';

const HISTORY_PAGE_LIMIT = 20;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function roleName(value: unknown): string {
  if (typeof value === 'number') {
    if (value === 1) return 'user';
    if (value === 2) return 'agent';
  }
  const raw = asString(value).trim().toUpperCase();
  if (raw === 'ROLE_USER' || raw === 'USER' || raw === '1') return 'user';
  if (raw === 'ROLE_AGENT' || raw === 'AGENT' || raw === '2') return 'agent';
  return raw.toLowerCase();
}

function partText(part: unknown): string {
  if (!isRecord(part)) return '';
  if (typeof part.text === 'string') return part.text;
  if (isRecord(part.content) && typeof part.content.value === 'string') return part.content.value;
  return '';
}

function partData(part: unknown): Record<string, unknown> | undefined {
  if (!isRecord(part)) return undefined;
  if (isRecord(part.data)) return part.data;
  if (isRecord(part.content) && isRecord(part.content.value)) return part.content.value;
  return undefined;
}

function metadataType(metadata: unknown): string {
  if (!isRecord(metadata)) return '';
  const value =
    metadata.adk_type || metadata.kagent_type || metadata.type || metadata['kagent.dev/type'];
  return typeof value === 'string' ? value : '';
}

function messageText(message: unknown): string {
  if (!isRecord(message) || !Array.isArray(message.parts)) return '';
  return message.parts.map(partText).filter(Boolean).join('');
}

function toolFromPart(part: unknown, fallbackStatus: string): ToolCallView | undefined {
  const data = partData(part);
  if (!data) return undefined;
  const type =
    metadataType(isRecord(part) ? part.metadata : undefined) || metadataType(data.metadata);
  const looksLikeCall =
    type === 'function_call' ||
    type === 'function_response' ||
    Boolean(
      data.name && (data.args || data.arguments || data.response || data.result || data.status)
    );
  if (!looksLikeCall) return undefined;
  const name = asString(data.name) || asString(data.tool) || 'tool';
  const id = asString(data.id) || asString(data.call_id) || name;
  const status =
    type === 'function_response' || data.response || data.result
      ? 'completed'
      : asString(data.status) || fallbackStatus;
  return { id, name, status, payload: data };
}

function collectTools(task: Record<string, unknown>): ToolCallView[] {
  const tools: ToolCallView[] = [];
  const seen = new Set<string>();
  const sources: unknown[] = [];
  if (Array.isArray(task.history)) sources.push(...task.history);
  if (isRecord(task.status) && task.status.message) sources.push(task.status.message);
  if (Array.isArray(task.artifacts)) sources.push(...task.artifacts);
  for (const source of sources) {
    const parts = isRecord(source) && Array.isArray(source.parts) ? source.parts : [];
    for (const part of parts) {
      const tool = toolFromPart(part, 'completed');
      if (!tool) continue;
      const index = tools.findIndex(item => item.id === tool.id);
      if (index >= 0) tools[index] = { ...tools[index], ...tool };
      else if (!seen.has(tool.id)) {
        seen.add(tool.id);
        tools.push(tool);
      }
    }
  }
  return tools;
}

function taskTimestamp(task: Record<string, unknown>): number {
  const status = isRecord(task.status) ? task.status : undefined;
  const stamp =
    asString(status?.timestamp) || asString(task.createdAt) || asString(task.created_at);
  const value = Date.parse(stamp);
  return Number.isFinite(value) ? value : 0;
}

function uniqueTexts(values: string[]): string[] {
  const seen = new Set<string>();
  const next: string[] = [];
  for (const value of values) {
    const text = value.trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    next.push(text);
  }
  return next;
}

export function conversationFromTasks(tasks: unknown[]): ConversationTurn[] {
  const records = tasks
    .filter(isRecord)
    .slice()
    .sort((left, right) => {
      const delta = taskTimestamp(left) - taskTimestamp(right);
      if (delta !== 0) return delta;
      return asString(left.id).localeCompare(asString(right.id));
    });

  return records.map((task, index) => {
    const history = Array.isArray(task.history) ? task.history : [];
    const userTexts = uniqueTexts(
      history
        .filter(message => isRecord(message) && roleName(message.role) === 'user')
        .map(messageText)
    );
    const historyAgentTexts = uniqueTexts(
      history
        .filter(message => isRecord(message) && roleName(message.role) === 'agent')
        .map(messageText)
    );
    const artifacts = Array.isArray(task.artifacts) ? task.artifacts : [];
    const artifactViews = artifacts.flatMap((artifact, artifactIndex) => {
      if (!isRecord(artifact) || !Array.isArray(artifact.parts)) return [];
      const text = artifact.parts.map(partText).filter(Boolean).join('');
      if (!text) return [];
      return [
        {
          id:
            asString(artifact.artifactId) ||
            asString(artifact.artifact_id) ||
            `artifact-${artifactIndex + 1}`,
          text,
        },
      ];
    });
    const artifactTexts = uniqueTexts(artifactViews.map(item => item.text));
    const statusMessage = isRecord(task.status) ? messageText(task.status.message) : '';
    const agentText =
      artifactTexts.join('') ||
      historyAgentTexts.join('\n') ||
      (roleName(
        isRecord(task.status) && isRecord(task.status.message) ? task.status.message.role : ''
      ) === 'agent'
        ? statusMessage
        : '');
    const status =
      mapTaskStatus(
        isRecord(task.status) && typeof task.status.state === 'string'
          ? task.status.state
          : undefined
      ) || ('Completed' as TaskStatusLabel);
    return {
      id: asString(task.id) || `task-${index + 1}`,
      userText: userTexts[0] || '',
      agentText,
      status,
      tools: collectTools(task),
      artifacts: artifactViews,
      streaming: false,
      contextId: asString(task.contextId) || asString(task.context_id) || undefined,
    };
  });
}

export function listTasksFromPayload(payload: unknown): {
  tasks: unknown[];
  nextPageToken: string;
} {
  if (!isRecord(payload)) return { tasks: [], nextPageToken: '' };
  if (payload.error) {
    const error = isRecord(payload.error) ? payload.error : { message: String(payload.error) };
    throw new Error(asString(error.message) || JSON.stringify(payload.error));
  }
  const result = isRecord(payload.result) ? payload.result : payload;
  const tasks = Array.isArray(result.tasks)
    ? result.tasks
    : isRecord(result.result) && Array.isArray(result.result.tasks)
    ? result.result.tasks
    : [];
  const nextPageToken =
    asString(result.nextPageToken) ||
    asString(result.next_page_token) ||
    (isRecord(result.result)
      ? asString(result.result.nextPageToken) || asString(result.result.next_page_token)
      : '');
  return { tasks, nextPageToken };
}

export function firstUserMessageFromTasks(tasks: unknown[]): string {
  return (
    conversationFromTasks(tasks)
      .map(turn => turn.userText)
      .find(Boolean) || ''
  );
}

export { HISTORY_PAGE_LIMIT };
