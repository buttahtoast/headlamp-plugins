import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchAgentCard, runtimeErrorMessage } from './a2a';
import { connectCall, connectUrl, services } from './connect';
import { authorizationHeaders, readStoredToken, resolveClusterToken } from './token';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Connect API client', () => {
  it('posts Connect JSON under /kagent-api/api with the bearer token', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ sessions: [{ id: 's1' }] }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await connectCall<{ sessions: { id: string }[] }>('/kagent-api', 'oidc-token', {
      service: services.sessions,
      method: 'ListSessions',
      body: { agent: { namespace: 'kagent', name: 'assistant' } },
    });
    expect(result.sessions[0].id).toBe('s1');
    expect(fetchMock).toHaveBeenCalledWith(
      '/kagent-api/api/kagent.api.v1.SessionService/ListSessions',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        headers: expect.objectContaining({
          Authorization: 'Bearer oidc-token',
          'Connect-Protocol-Version': '1',
        }),
      })
    );
    expect(connectUrl('/kagent-api', services.memory, 'List')).toBe(
      '/kagent-api/api/kagent.runtime.v1.MemoryService/List'
    );
  });

  it('maps 401, 403, and 404 runtime responses to clear errors', async () => {
    for (const status of [401, 403, 404]) {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: false,
          status,
          text: async () => '',
        })
      );
      await expect(
        connectCall('/kagent-api', 'token', { service: services.sessions, method: 'ListSessions' })
      ).rejects.toMatchObject({ status, message: runtimeErrorMessage(status, '', 'proxy') });
    }
  });

  it('explains an unreachable proxy', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(
      connectCall('/kagent-api', undefined, {
        service: services.sandboxes,
        method: 'ListSandboxes',
      })
    ).rejects.toThrow(/could not be reached/);
  });
});

describe('token forwarding', () => {
  it('prefers Headlamp getToken and falls back to stored cluster tokens', () => {
    const storage = {
      getItem: (key: string) =>
        key === 'tokens' ? JSON.stringify({ kind: 'stored-token' }) : null,
    };
    expect(resolveClusterToken('kind', () => 'live-token', storage)).toBe('live-token');
    expect(resolveClusterToken('kind', () => undefined, storage)).toBe('stored-token');
    expect(readStoredToken('missing', storage)).toBeUndefined();
    expect(authorizationHeaders('abc')).toEqual({ Authorization: 'Bearer abc' });
    expect(authorizationHeaders()).toEqual({});
  });

  it('sends Authorization on agent card requests', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ name: 'assistant', capabilities: { streaming: true } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    await fetchAgentCard('/kagent-api', 'kagent', 'assistant', 'cluster-token');
    const headers = fetchMock.mock.calls[0][1].headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer cluster-token');
  });
});
