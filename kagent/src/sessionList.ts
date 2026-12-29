export interface AgentSession {
  id: string;
  name?: string;
  creator?: string;
  state?: string;
  contextId?: string;
  createdAt?: string;
  updatedAt?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function timestampValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (isRecord(value) && (typeof value.seconds === 'number' || typeof value.seconds === 'string')) {
    const seconds = Number(value.seconds);
    if (Number.isFinite(seconds)) return new Date(seconds * 1000).toISOString();
  }
  return '';
}

export function normalizeSession(value: unknown): AgentSession | undefined {
  if (!isRecord(value)) return undefined;
  const id = asString(value.id) || asString(value.contextId) || asString(value.context_id);
  if (!id) return undefined;
  return {
    id,
    name: asString(value.name) || undefined,
    creator: asString(value.creator) || undefined,
    state: asString(value.state) || undefined,
    contextId: asString(value.contextId) || asString(value.context_id) || id,
    createdAt: timestampValue(value.createdAt) || timestampValue(value.created_at) || undefined,
    updatedAt: timestampValue(value.updatedAt) || timestampValue(value.updated_at) || undefined,
  };
}

export function sessionTime(session: AgentSession): number {
  const stamp = Date.parse(session.updatedAt || session.createdAt || '');
  return Number.isFinite(stamp) ? stamp : 0;
}

export function sortSessionsNewestFirst(sessions: AgentSession[]): AgentSession[] {
  return sessions.slice().sort((left, right) => {
    const delta = sessionTime(right) - sessionTime(left);
    if (delta !== 0) return delta;
    return right.id.localeCompare(left.id);
  });
}

export function shortSessionId(id: string) {
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

export function sessionLabel(session: AgentSession) {
  return session.name?.trim() || shortSessionId(session.id);
}

export function sessionTimeLabel(session: AgentSession) {
  const stamp = session.updatedAt || session.createdAt;
  if (!stamp) return '';
  const date = new Date(stamp);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function sessionsFromResponse(payload: unknown): {
  sessions: AgentSession[];
  nextPageToken: string;
} {
  if (!isRecord(payload)) return { sessions: [], nextPageToken: '' };
  const raw = Array.isArray(payload.sessions) ? payload.sessions : [];
  const page = isRecord(payload.page) ? payload.page : payload;
  return {
    sessions: sortSessionsNewestFirst(
      raw.map(normalizeSession).filter((item): item is AgentSession => Boolean(item))
    ),
    nextPageToken: asString(page.nextPageToken) || asString(page.next_page_token),
  };
}
