import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchAgentCard, streamChat } from './a2a';
import { connectCall, services } from './connect';
import {
  agentCardUrl,
  agentChatUrl,
  containsClientUserId,
  discoveryUrl,
  runtimeCallUrl,
  scopedRuntimeBody,
  stripClientUserId,
  SUBRESOURCES,
  subresourceUrl,
} from './transport';

const client = {
  mode: 'subresources' as const,
  cluster: 'kind-kagent',
  namespace: 'kagent',
  name: 'assistant',
  appUrl: '',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('subresources URL building', () => {
  it('builds Headlamp cluster proxy URLs for all eight subresources', () => {
    const prefix =
      '/clusters/kind-kagent/apis/subresources.kagent.dev/v1alpha3/namespaces/kagent/agents/assistant';
    expect(subresourceUrl(client, SUBRESOURCES.card)).toBe(`${prefix}/card`);
    expect(subresourceUrl(client, SUBRESOURCES.chat)).toBe(`${prefix}/chat`);
    expect(runtimeCallUrl(client, services.sessions, 'ListSessions')).toBe(
      `${prefix}/sessions?method=ListSessions`
    );
    expect(runtimeCallUrl(client, services.sessions, 'UpdateSessionName')).toBe(
      `${prefix}/sessions?method=UpdateSessionName`
    );
    expect(runtimeCallUrl(client, services.tasks, 'ListTasks')).toBe(
      `${prefix}/tasks?method=ListTasks`
    );
    expect(runtimeCallUrl(client, services.memory, 'List')).toBe(`${prefix}/memories?method=List`);
    expect(runtimeCallUrl(client, services.schedules, 'ListScheduledRuns')).toBe(
      `${prefix}/scheduledruns?method=ListScheduledRuns`
    );
    expect(runtimeCallUrl(client, services.sandboxes, 'ListSandboxes')).toBe(
      `${prefix}/sandboxes?method=ListSandboxes`
    );
    expect(runtimeCallUrl(client, services.checkpoints, 'ListCheckpoints')).toBe(
      `${prefix}/checkpoints?method=ListCheckpoints`
    );
    expect(agentCardUrl(client)).toBe(`${prefix}/card`);
    expect(agentChatUrl(client)).toBe(`${prefix}/chat`);
    expect(discoveryUrl('kind-kagent', '/headlamp')).toBe(
      '/headlamp/clusters/kind-kagent/apis/subresources.kagent.dev/v1alpha3'
    );
  });

  it('respects Headlamp base URL and encodes cluster, namespace, and name', () => {
    expect(
      subresourceUrl(
        {
          cluster: 'kind/kagent',
          namespace: 'team a',
          name: 'agent/1',
          appUrl: 'https://headlamp.example/ui',
        },
        'card'
      )
    ).toBe(
      'https://headlamp.example/ui/clusters/kind%2Fkagent/apis/subresources.kagent.dev/v1alpha3/namespaces/team%20a/agents/agent%2F1/card'
    );
  });

  it('keeps same-origin reverse proxy URLs in fallback mode', () => {
    const proxy = { ...client, mode: 'proxy' as const, proxyBase: '/kagent-api' };
    expect(agentCardUrl(proxy)).toBe(
      '/kagent-api/agents/kagent/assistant/.well-known/agent-card.json'
    );
    expect(agentChatUrl(proxy)).toBe('/kagent-api/agents/kagent/assistant');
    expect(runtimeCallUrl(proxy, services.sessions, 'ListSessions')).toBe(
      '/kagent-api/api/kagent.api.v1.SessionService/ListSessions'
    );
  });
});

describe('Connect JSON payloads', () => {
  it('never sends user_id or userId in subresources request bodies', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ sessions: [] }),
    });
    vi.stubGlobal('fetch', fetchMock);
    await connectCall(client, 'token', {
      service: services.sessions,
      method: 'ListSessions',
      body: {
        user_id: 'should-not-send',
        userId: 'should-not-send',
        nested: { user_id: 'nope', keep: true },
        agent: { namespace: 'other', name: 'other' },
      },
    });
    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(containsClientUserId(body)).toBe(false);
    expect(JSON.stringify(body)).not.toMatch(/user_id|userId/);
    expect(body.agent).toBeUndefined();
    expect(body.nested).toEqual({ keep: true });
    expect(fetchMock.mock.calls[0][0]).toBe(
      '/clusters/kind-kagent/apis/subresources.kagent.dev/v1alpha3/namespaces/kagent/agents/assistant/sessions?method=ListSessions'
    );
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(init.credentials).toBe('include');
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('user_id');
  });

  it('strips identity fields from nested payloads', () => {
    expect(stripClientUserId({ userId: 'a', keep: 1, list: [{ user_id: 'b', id: 2 }] })).toEqual({
      keep: 1,
      list: [{ id: 2 }],
    });
    expect(
      scopedRuntimeBody(client, { user_id: 'x', agentName: 'kagent/assistant', sessionId: 's1' })
    ).toEqual({ sessionId: 's1' });
  });
});

describe('SSE chat over /chat', () => {
  it('streams A2A events from the chat subresource with fetch and AbortController', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"result":{"status":{"state":"TASK_STATE_WORKING"}}}\n\n')
        );
        controller.enqueue(
          encoder.encode('data: {"result":{"artifact":{"parts":[{"text":"hello"}]}}}\n\n')
        );
        controller.close();
      },
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      body: stream,
      text: async () => '',
    });
    vi.stubGlobal('fetch', fetchMock);
    const turns: string[] = [];
    const abort = new AbortController();
    await streamChat({
      client,
      namespace: 'kagent',
      name: 'assistant',
      text: 'ping',
      token: 'cluster-token',
      signal: abort.signal,
      onEvent: next => turns.push(...next.map(turn => `${turn.role}:${turn.text}`)),
    });
    expect(fetchMock.mock.calls[0][0]).toBe(
      '/clusters/kind-kagent/apis/subresources.kagent.dev/v1alpha3/namespaces/kagent/agents/assistant/chat'
    );
    expect(fetchMock.mock.calls[0][1].credentials).toBe('include');
    expect(fetchMock.mock.calls[0][1].signal).toBe(abort.signal);
    const headers = fetchMock.mock.calls[0][1].headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer cluster-token');
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).method).toBe('SendStreamingMessage');
    expect(JSON.stringify(JSON.parse(fetchMock.mock.calls[0][1].body))).not.toMatch(
      /user_id|userId/
    );
    expect(turns).toEqual(['status:Working', 'agent:hello']);
  });

  it('loads the agent card from /card', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ name: 'assistant', capabilities: { streaming: true } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    await fetchAgentCard(client, 'kagent', 'assistant', 'cluster-token');
    expect(fetchMock.mock.calls[0][0]).toBe(
      '/clusters/kind-kagent/apis/subresources.kagent.dev/v1alpha3/namespaces/kagent/agents/assistant/card'
    );
  });
});
