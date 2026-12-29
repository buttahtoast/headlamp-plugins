import { afterEach, describe, expect, it, vi } from 'vitest';
import { interpretA2AEvent, listSessionTasks, listTasksRequest, streamingRequest } from './a2a';
import { parseSseBlock, readSseStream, SseParser } from './sse';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SSE stream parsing', () => {
  it('parses events split across chunks and ignores comments', () => {
    const parser = new SseParser();
    expect(parser.push(': keep-alive\n\ndata: {"result":')).toEqual([]);
    expect(parser.push('{"kind":"status"}}\n\n')).toEqual([
      { data: '{"result":{"kind":"status"}}', event: undefined, id: undefined },
    ]);
  });

  it('joins multi-line data fields', () => {
    expect(parseSseBlock('event: message\ndata: hello\ndata: world')).toEqual({
      event: 'message',
      data: 'hello\nworld',
      id: undefined,
    });
  });

  it('reads a ReadableStream body', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"result":{"status":{"state":"TASK_STATE_WORKING"}}}\n\n')
        );
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });
    const events = [];
    for await (const event of readSseStream(stream)) events.push(event.data);
    expect(events).toEqual(['{"result":{"status":{"state":"TASK_STATE_WORKING"}}}', '[DONE]']);
  });

  it('renders streamed tokens, tool calls, and JSON-RPC errors', () => {
    expect(
      interpretA2AEvent({
        data: JSON.stringify({
          result: { artifact: { parts: [{ text: 'Hello' }] } },
        }),
      })
    ).toEqual([expect.objectContaining({ role: 'agent', text: 'Hello' })]);
    expect(
      interpretA2AEvent({
        data: JSON.stringify({
          result: { status: { state: 'TASK_STATE_WORKING' }, toolCall: { name: 'search' } },
        }),
      }).map(turn => turn.role)
    ).toEqual(['status', 'tool']);
    expect(
      interpretA2AEvent({
        data: JSON.stringify({
          result: { status: { state: 'TASK_STATE_WORKING' } },
        }),
      })[0]
    ).toEqual(expect.objectContaining({ role: 'status', text: 'Working', status: 'Working' }));
    expect(
      interpretA2AEvent({ data: JSON.stringify({ error: { message: 'denied' } }) })[0]
    ).toEqual(expect.objectContaining({ role: 'error', text: 'denied' }));
  });

  it('builds an A2A SendStreamingMessage request', () => {
    const request = streamingRequest('ping', 'session-1');
    expect(request.method).toBe('SendStreamingMessage');
    expect(request.params.message.contextId).toBe('session-1');
    expect(request.params.message.parts[0].text).toBe('ping');
  });

  it('builds an A2A ListTasks request for one session', () => {
    const request = listTasksRequest('session-1', 'page-2');
    expect(request.method).toBe('ListTasks');
    expect(request.params).toEqual({
      contextId: 'session-1',
      includeArtifacts: true,
      pageSize: 50,
      pageToken: 'page-2',
    });
  });

  it('loads session history with JSON-RPC ListTasks over /chat', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          jsonrpc: '2.0',
          result: {
            tasks: [
              {
                id: 'task-1',
                contextId: 'session-1',
                status: { state: 'TASK_STATE_COMPLETED' },
                history: [{ role: 'ROLE_USER', parts: [{ text: 'Hello' }] }],
                artifacts: [{ artifactId: 'reply', parts: [{ text: 'Hi' }] }],
              },
            ],
            nextPageToken: '',
          },
        }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const tasks = await listSessionTasks({
      client: {
        mode: 'subresources',
        cluster: 'kind-kagent',
        namespace: 'kagent',
        name: 'assistant',
        appUrl: '',
      },
      namespace: 'kagent',
      name: 'assistant',
      contextId: 'session-1',
      token: 'cluster-token',
    });
    expect(tasks).toHaveLength(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      '/clusters/kind-kagent/apis/subresources.kagent.dev/v1alpha3/namespaces/kagent/agents/assistant/chat'
    );
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.method).toBe('ListTasks');
    expect(body.params.contextId).toBe('session-1');
    expect(body.params.includeArtifacts).toBe(true);
    expect(JSON.stringify(body)).not.toMatch(/user_id|userId/);
  });
});
