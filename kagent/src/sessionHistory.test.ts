import { describe, expect, it } from 'vitest';
import {
  conversationFromTasks,
  firstUserMessageFromTasks,
  listTasksFromPayload,
} from './sessionHistory';
import { conversationToThreadMessages } from './threadMessages';

describe('session history reconstruction', () => {
  it('rebuilds a conversation from A2A ListTasks history and artifacts', () => {
    const conversation = conversationFromTasks([
      {
        id: 'task-2',
        contextId: 'session-1',
        status: { state: 'TASK_STATE_COMPLETED', timestamp: '2026-12-29T09:01:00Z' },
        history: [
          {
            messageId: 'user-2',
            role: 'ROLE_USER',
            parts: [{ text: 'And the namespace?' }],
          },
        ],
        artifacts: [{ artifactId: 'reply', parts: [{ text: 'It lives in kagent.' }] }],
      },
      {
        id: 'task-1',
        context_id: 'session-1',
        status: { state: 'TASK_STATE_COMPLETED', timestamp: '2026-12-29T09:00:00Z' },
        history: [
          {
            message_id: 'user-1',
            role: 'ROLE_USER',
            parts: [{ text: 'Summarize this agent' }],
          },
          {
            messageId: 'user-1-dup',
            role: 'user',
            parts: [{ text: 'Summarize this agent' }],
          },
        ],
        artifacts: [
          {
            artifact_id: 'tool-lookup',
            parts: [
              {
                data: {
                  id: 'call-lookup',
                  name: 'lookup',
                  response: { matches: 2 },
                },
                metadata: { kagent_type: 'function_response' },
              },
            ],
          },
          { artifactId: 'reply', parts: [{ text: 'The assistant is Ready.' }] },
        ],
      },
    ]);

    expect(conversation).toHaveLength(2);
    expect(conversation[0].userText).toBe('Summarize this agent');
    expect(conversation[0].agentText).toBe('The assistant is Ready.');
    expect(conversation[0].tools[0]).toEqual(
      expect.objectContaining({ id: 'call-lookup', name: 'lookup', status: 'completed' })
    );
    expect(conversation[1].userText).toBe('And the namespace?');
    expect(conversation[1].agentText).toBe('It lives in kagent.');
    expect(conversation[0].contextId).toBe('session-1');
    expect(
      firstUserMessageFromTasks([
        {
          id: 'task-1',
          history: [{ role: 'ROLE_USER', parts: [{ text: 'Summarize this agent' }] }],
        },
      ])
    ).toBe('Summarize this agent');

    const messages = conversationToThreadMessages(conversation);
    expect(messages).toHaveLength(4);
    expect(messages[0].content).toEqual([{ type: 'text', text: 'Summarize this agent' }]);
    expect(messages[1].content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'tool-call', toolName: 'lookup' }),
        expect.objectContaining({ type: 'text', text: 'The assistant is Ready.' }),
      ])
    );
  });

  it('reads ListTasks JSON-RPC pages and surfaces protocol errors', () => {
    expect(
      listTasksFromPayload({
        jsonrpc: '2.0',
        result: {
          tasks: [{ id: 'task-1' }],
          nextPageToken: 'page-2',
        },
      })
    ).toEqual({ tasks: [{ id: 'task-1' }], nextPageToken: 'page-2' });
    expect(() => listTasksFromPayload({ error: { message: 'session not found' } })).toThrow(
      /session not found/
    );
  });
});
