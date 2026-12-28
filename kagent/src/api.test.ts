import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@kinvolk/headlamp-plugin/lib/ApiProxy', () => ({
  request: vi.fn(),
}));

import { request } from '@kinvolk/headlamp-plugin/lib/ApiProxy';
import { allowed, listResources } from './api';
import { resources } from './model';

const requestMock = vi.mocked(request);

beforeEach(() => {
  requestMock.mockReset();
});

describe('SelfSubjectAccessReview', () => {
  it('checks update on a named Agent for chat authorization', async () => {
    requestMock.mockResolvedValueOnce({ status: { allowed: true } });
    await expect(
      allowed('kind', {
        group: 'api.kagent.dev',
        resource: 'agents',
        verb: 'update',
        namespace: 'team-a',
        name: 'assistant',
      })
    ).resolves.toBe(true);
    expect(requestMock).toHaveBeenCalledWith(
      '/apis/authorization.k8s.io/v1/selfsubjectaccessreviews',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('"verb":"update"'),
      })
    );
    expect(requestMock.mock.calls[0][1].body).toContain('"name":"assistant"');
  });

  it('checks create on agents/chat for subresources chat authorization', async () => {
    requestMock.mockResolvedValueOnce({ status: { allowed: false } });
    await expect(
      allowed('kind', {
        group: 'subresources.kagent.dev',
        resource: 'agents/chat',
        verb: 'create',
        namespace: 'team-a',
        name: 'tenant-assistant',
      })
    ).resolves.toBe(false);
    expect(requestMock.mock.calls[0][1].body).toContain('"resource":"agents/chat"');
    expect(requestMock.mock.calls[0][1].body).toContain('"group":"subresources.kagent.dev"');
    expect(requestMock.mock.calls[0][1].body).toContain('"verb":"create"');
  });

  it('treats SSAR failures as denied', async () => {
    requestMock.mockRejectedValueOnce(new Error('forbidden'));
    await expect(
      allowed('kind', {
        group: 'api.kagent.dev',
        resource: 'agents',
        verb: 'update',
        namespace: 'team-a',
      })
    ).resolves.toBe(false);
  });
});

describe('namespace-aware listing', () => {
  it('falls back to per-namespace lists when cluster-wide list is forbidden', async () => {
    requestMock.mockRejectedValueOnce(Object.assign(new Error('forbidden'), { status: 403 }));
    requestMock.mockResolvedValueOnce({
      items: [
        {
          apiVersion: 'api.kagent.dev/v1alpha3',
          kind: 'Agent',
          metadata: { name: 'a', namespace: 'team-a' },
        },
      ],
    });
    const result = await listResources('kind', resources.agents, ['team-a']);
    expect(result.items).toHaveLength(1);
    expect(requestMock.mock.calls[1][0]).toContain('/namespaces/team-a/agents');
  });

  it('lists Substrate resources from workerpools and sandboxconfigs only', async () => {
    requestMock.mockResolvedValueOnce({ items: [] });
    await listResources('kind', resources.workerpools, ['team-a']);
    expect(requestMock.mock.calls[0][0]).toContain('/apis/ate.dev/v1/workerpools');
    expect(requestMock.mock.calls[0][0]).not.toContain('/sandboxes');
    requestMock.mockResolvedValueOnce({ items: [] });
    await listResources('kind', resources.sandboxconfigs, []);
    expect(requestMock.mock.calls[1][0]).toContain('/apis/ate.dev/v1/sandboxconfigs');
    expect(requestMock.mock.calls[1][0]).not.toContain('/sandboxes');
  });
});
