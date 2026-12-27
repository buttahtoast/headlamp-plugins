import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@kinvolk/headlamp-plugin/lib/ApiProxy', () => ({
  request: vi.fn(),
}));

import { request } from '@kinvolk/headlamp-plugin/lib/ApiProxy';
import { allowed, discoverMemoryDescriptor, listResources } from './api';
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
});

describe('Memory API discovery', () => {
  it('falls back to the legacy kagent.dev Memory CRD when v1alpha3 is absent', async () => {
    requestMock.mockRejectedValueOnce(Object.assign(new Error('not found'), { status: 404 }));
    requestMock.mockRejectedValueOnce(Object.assign(new Error('not found'), { status: 404 }));
    requestMock.mockResolvedValueOnce({ resources: [{ name: 'memories' }] });
    await expect(discoverMemoryDescriptor('kind')).resolves.toMatchObject({
      kind: 'Memory',
      plural: 'memories',
      group: 'kagent.dev',
      version: 'v1alpha1',
    });
  });
});
