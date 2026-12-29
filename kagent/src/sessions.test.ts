import { afterEach, describe, expect, it, vi } from 'vitest';
import { updateSessionName } from './sessions';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('session rename', () => {
  it('posts kagent 1.0.3 UpdateSessionName JSON with sessionId and name', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          session: { id: '11111111-1111-4111-8111-111111111111', name: 'Ops review' },
        }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const session = await updateSessionName(
      {
        mode: 'subresources',
        cluster: 'kind-kagent',
        namespace: 'kagent',
        name: 'assistant',
        appUrl: '',
      },
      '11111111-1111-4111-8111-111111111111',
      'Ops review'
    );
    expect(session).toEqual({
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Ops review',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/clusters/kind-kagent/apis/subresources.kagent.dev/v1alpha3/namespaces/kagent/agents/assistant/sessions?method=UpdateSessionName',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          sessionId: '11111111-1111-4111-8111-111111111111',
          name: 'Ops review',
        }),
      })
    );
  });
});
