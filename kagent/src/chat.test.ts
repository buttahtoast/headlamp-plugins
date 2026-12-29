import { describe, expect, it } from 'vitest';
import {
  applyChatEvents,
  chatPageHref,
  chatPagePath,
  chatSessionKey,
  clearChatSession,
  clusterRoutePath,
  conversationContextId,
  finishConversationTurn,
  interpretA2APayload,
  mapTaskStatus,
  readAgentTab,
  readChatSession,
  readLastChatAgent,
  startConversationTurn,
  statusIsProminent,
  toolStatusLabel,
  writeAgentTab,
  writeChatSession,
  writeLastChatAgent,
} from './chat';
import { conversationToThreadMessages } from './threadMessages';

describe('task status mapping', () => {
  it('maps kagent A2A enums to human-readable labels', () => {
    expect(mapTaskStatus('TASK_STATE_SUBMITTED')).toBe('Submitted');
    expect(mapTaskStatus('TASK_STATE_WORKING')).toBe('Working');
    expect(mapTaskStatus('TASK_STATE_COMPLETED')).toBe('Completed');
    expect(mapTaskStatus('TASK_STATE_FAILED')).toBe('Failed');
    expect(mapTaskStatus('TASK_STATE_CANCELED')).toBe('Canceled');
    expect(mapTaskStatus('cancelled')).toBe('Canceled');
    expect(mapTaskStatus('TASK_STATE_INPUT_REQUIRED')).toBe('Input required');
    expect(toolStatusLabel('running')).toBe('Running');
    expect(toolStatusLabel('completed')).toBe('Completed');
    expect(statusIsProminent('Completed')).toBe(false);
    expect(statusIsProminent('Working')).toBe(true);
    expect(statusIsProminent('Failed')).toBe(true);
    expect(statusIsProminent('Canceled')).toBe(true);
    expect(chatSessionKey('kind-kagent', 'kagent', 'assistant')).toBe(
      'kagent-session:kind-kagent:kagent/assistant'
    );
  });

  it('persists the active chat session across remounts', () => {
    writeChatSession('kind-kagent', 'kagent', 'assistant', 'session-1');
    expect(readChatSession('kind-kagent', 'kagent', 'assistant')).toBe('session-1');
    clearChatSession('kind-kagent', 'kagent', 'assistant');
    expect(readChatSession('kind-kagent', 'kagent', 'assistant')).toBeUndefined();
  });

  it('persists the Agent tab so Chat can reopen after reload', () => {
    writeAgentTab('kind-kagent', 'kagent', 'assistant', 'chat');
    expect(readAgentTab('kind-kagent', 'kagent', 'assistant')).toBe('chat');
  });

  it('remembers the last Chat page Agent and builds the dedicated Chat path', () => {
    writeLastChatAgent('kind-kagent', 'kagent', 'assistant');
    expect(readLastChatAgent('kind-kagent')).toEqual({ namespace: 'kagent', name: 'assistant' });
    expect(chatPagePath('kagent', 'assistant', '11111111-1111-4111-8111-111111111111')).toBe(
      '/kagent/chat?namespace=kagent&name=assistant&session=11111111-1111-4111-8111-111111111111'
    );
    expect(clusterRoutePath('kind-kagent', '/kagent/chat')).toBe('/c/kind-kagent/kagent/chat');
    expect(
      chatPageHref('kind-kagent', 'kagent', 'assistant', '11111111-1111-4111-8111-111111111111')
    ).toBe(
      '/c/kind-kagent/kagent/chat?namespace=kagent&name=assistant&session=11111111-1111-4111-8111-111111111111'
    );
  });

  it('keeps @ and other cluster-name characters in Headlamp cluster routes', () => {
    const cluster = 'user@example.com@cluster-a';
    expect(clusterRoutePath(cluster, '/kagent/chat')).toBe(
      '/c/user@example.com@cluster-a/kagent/chat'
    );
    expect(clusterRoutePath(cluster, '/kagent/chat')).not.toContain('%40');
    expect(chatPageHref(cluster, 'team-a', 'assistant')).toBe(
      '/c/user@example.com@cluster-a/kagent/chat?namespace=team-a&name=assistant'
    );
    expect(clusterRoutePath(cluster, '/kagent/agents/team-a/assistant')).toBe(
      '/c/user@example.com@cluster-a/kagent/agents/team-a/assistant'
    );
    expect(clusterRoutePath(cluster, '/c/user%40example.com%40cluster-a/kagent/chat')).toBe(
      '/c/user@example.com@cluster-a/kagent/chat'
    );
  });
});

describe('A2A event interpretation', () => {
  it('reads JSON-RPC status, artifact, and tool events', () => {
    expect(
      interpretA2APayload({
        jsonrpc: '2.0',
        result: {
          statusUpdate: {
            contextId: 'session-1',
            status: { state: 'TASK_STATE_WORKING' },
          },
        },
      })
    ).toEqual([
      expect.objectContaining({ role: 'status', status: 'Working', contextId: 'session-1' }),
    ]);
    expect(
      interpretA2APayload({
        result: {
          artifactUpdate: {
            append: true,
            artifact: { artifactId: 'reply', parts: [{ text: 'Hello' }] },
          },
        },
      })
    ).toEqual([expect.objectContaining({ role: 'agent', text: 'Hello', append: true })]);
    expect(
      interpretA2APayload({
        result: {
          artifact: {
            parts: [
              {
                data: { id: 'call-1', name: 'lookup', args: { query: 'pods' } },
                metadata: { kagent_type: 'function_call' },
              },
            ],
          },
        },
      })
    ).toEqual([
      expect.objectContaining({
        role: 'tool',
        tool: expect.objectContaining({ id: 'call-1', name: 'lookup' }),
      }),
    ]);
  });

  it('reads a Task snapshot and ADK function_response parts', () => {
    const events = interpretA2APayload({
      result: {
        task: {
          contextId: 'session-2',
          status: { state: 'TASK_STATE_COMPLETED' },
          artifacts: [
            {
              artifactId: 'reply',
              parts: [{ text: 'Done' }],
            },
            {
              artifactId: 'tool',
              parts: [
                {
                  data: { id: 'call-1', name: 'lookup', response: { matches: 2 } },
                  metadata: { adk_type: 'function_response' },
                },
              ],
            },
          ],
        },
      },
    });
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: 'status', status: 'Completed', contextId: 'session-2' }),
        expect.objectContaining({ role: 'agent', text: 'Done' }),
        expect.objectContaining({
          role: 'tool',
          tool: expect.objectContaining({ name: 'lookup', status: 'completed' }),
        }),
      ])
    );
    expect(conversationContextId(events)).toBe('session-2');
  });
});

describe('conversation turn grouping', () => {
  it('accumulates streamed tokens and keeps one status per turn', () => {
    let conversation = [startConversationTurn('Summarize this agent')];
    conversation = applyChatEvents(
      conversation,
      interpretA2APayload({
        result: {
          statusUpdate: { contextId: 'session-1', status: { state: 'TASK_STATE_WORKING' } },
        },
      })
    );
    conversation = applyChatEvents(
      conversation,
      interpretA2APayload({
        result: { toolCall: { id: 'lookup', name: 'lookup', status: 'running' } },
      })
    );
    conversation = applyChatEvents(
      conversation,
      interpretA2APayload({
        result: {
          artifactUpdate: { artifact: { artifactId: 'reply', parts: [{ text: 'Hello' }] } },
        },
      })
    );
    conversation = applyChatEvents(
      conversation,
      interpretA2APayload({
        result: {
          artifactUpdate: {
            append: true,
            artifact: { artifactId: 'reply', parts: [{ text: ' world' }] },
          },
        },
      })
    );
    conversation = applyChatEvents(
      conversation,
      interpretA2APayload({ result: { status: { state: 'TASK_STATE_COMPLETED' } } })
    );
    conversation = finishConversationTurn(conversation);
    expect(conversation).toHaveLength(1);
    expect(conversation[0].userText).toBe('Summarize this agent');
    expect(conversation[0].agentText).toBe('Hello world');
    expect(conversation[0].status).toBe('Completed');
    expect(conversation[0].contextId).toBe('session-1');
    expect(conversation[0].tools[0]).toEqual(
      expect.objectContaining({ name: 'lookup', status: 'running' })
    );
  });

  it('replaces an artifact when append is false and keeps separate turns', () => {
    let conversation = [startConversationTurn('First')];
    conversation = applyChatEvents(
      conversation,
      interpretA2APayload({
        result: { artifactUpdate: { artifact: { artifactId: 'reply', parts: [{ text: 'Hel' }] } } },
      })
    );
    conversation = applyChatEvents(
      conversation,
      interpretA2APayload({
        result: {
          artifactUpdate: { artifact: { artifactId: 'reply', parts: [{ text: 'Hello' }] } },
        },
      })
    );
    conversation = finishConversationTurn(conversation);
    conversation = [...conversation, startConversationTurn('Second')];
    conversation = applyChatEvents(
      conversation,
      interpretA2APayload({
        result: {
          artifactUpdate: {
            artifact: { artifactId: 'reply', parts: [{ text: 'Follow-up reply' }] },
          },
        },
      })
    );
    conversation = finishConversationTurn(conversation);
    expect(conversation).toHaveLength(2);
    expect(conversation[0].agentText).toBe('Hello');
    expect(conversation[1].userText).toBe('Second');
    expect(conversation[1].agentText).toBe('Follow-up reply');
    expect(conversation[1].status).toBe('Completed');
  });
});

describe('assistant-ui thread conversion', () => {
  it('maps a conversation turn to user and assistant messages with tool parts', () => {
    let conversation = [startConversationTurn('Summarize this agent')];
    conversation = applyChatEvents(
      conversation,
      interpretA2APayload({
        result: { toolCall: { id: 'lookup', name: 'lookup', status: 'running' } },
      })
    );
    conversation = applyChatEvents(
      conversation,
      interpretA2APayload({
        result: {
          artifactUpdate: {
            artifact: { artifactId: 'reply', parts: [{ text: 'Hello **world**' }] },
          },
        },
      })
    );
    conversation = finishConversationTurn(conversation);
    const messages = conversationToThreadMessages(conversation);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual(
      expect.objectContaining({
        role: 'user',
        content: [{ type: 'text', text: 'Summarize this agent' }],
      })
    );
    expect(messages[1].role).toBe('assistant');
    expect(messages[1].status).toEqual({ type: 'complete', reason: 'stop' });
    expect(messages[1].content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'tool-call', toolName: 'lookup' }),
        expect.objectContaining({ type: 'text', text: 'Hello **world**' }),
      ])
    );
    expect(messages[1].metadata?.custom?.taskStatus).toBe('Completed');
  });
});
