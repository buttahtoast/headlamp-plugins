import { listSessionTasks } from './a2a';
import { connectCall, services } from './connect';
import { firstUserMessageFromTasks } from './sessionHistory';
import { AgentSession, sessionRenameRequest, sessionsFromResponse } from './sessionList';
import { RuntimeClient } from './transport';

export async function listAgentSessions(client: RuntimeClient, signal?: AbortSignal) {
  const sessions: AgentSession[] = [];
  let pageToken = '';
  for (let page = 0; page < 20; page += 1) {
    const response = await connectCall<Record<string, unknown>>(
      client,
      client.token,
      {
        service: services.sessions,
        method: 'ListSessions',
        body: {
          ...(client.mode === 'subresources'
            ? {}
            : { agent: { namespace: client.namespace, name: client.name } }),
          ...(pageToken ? { page: { pageToken } } : {}),
        },
      },
      signal
    );
    const listed = sessionsFromResponse(response);
    sessions.push(...listed.sessions);
    if (!listed.nextPageToken) return sessions;
    if (listed.nextPageToken === pageToken) {
      throw new Error('The kagent API repeated the same page of sessions.');
    }
    pageToken = listed.nextPageToken;
  }
  throw new Error('The kagent API offered too many pages of sessions.');
}

export async function updateSessionName(
  client: RuntimeClient,
  sessionId: string,
  name: string,
  signal?: AbortSignal
) {
  const response = await connectCall<{ session?: unknown }>(
    client,
    client.token,
    {
      service: services.sessions,
      method: 'UpdateSessionName',
      body: sessionRenameRequest(sessionId, name),
    },
    signal
  );
  return response.session;
}

export async function loadUnnamedSessionPreviews(
  client: RuntimeClient,
  sessions: AgentSession[],
  options: { canLoadHistory: boolean; signal?: AbortSignal }
) {
  const previews: Record<string, string> = {};
  if (!options.canLoadHistory) return previews;
  const unnamed = sessions.filter(session => !session.name?.trim()).slice(0, 20);
  await Promise.all(
    unnamed.map(async session => {
      try {
        const tasks = await listSessionTasks({
          client,
          namespace: client.namespace,
          name: client.name,
          contextId: session.contextId || session.id,
          token: client.token,
          signal: options.signal,
        });
        const first = firstUserMessageFromTasks(tasks);
        if (first) previews[session.id] = first;
      } catch (error) {
        if ((error as { name?: string }).name === 'AbortError' || options.signal?.aborted) {
          throw error;
        }
      }
    })
  );
  return previews;
}

export function withSessionPreviews(
  sessions: AgentSession[],
  previews: Record<string, string>
): AgentSession[] {
  return sessions.map(session =>
    session.name?.trim()
      ? session
      : { ...session, firstUserMessage: previews[session.id] || session.firstUserMessage }
  );
}
