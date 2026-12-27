import { describe, expect, it } from 'vitest';
import {
  chatAccess,
  memoryApiCandidates,
  normalizeProxyBase,
  readyLabel,
  resolveQueryNamespaces,
  resourcePath,
  resources,
  specSummary,
  writeControlsAllowed,
} from './model';

describe('CRD helpers', () => {
  it('builds namespaced and cluster-scoped API paths', () => {
    expect(resourcePath(resources.agents, 'kagent', 'assistant')).toBe(
      '/apis/api.kagent.dev/v1alpha3/namespaces/kagent/agents/assistant'
    );
    expect(resourcePath(resources.sandboxconfigs)).toBe('/apis/ate.dev/v1/sandboxconfigs');
    expect(resourcePath(resources.memories, 'team-a', 'shared')).toBe(
      '/apis/api.kagent.dev/v1alpha3/namespaces/team-a/memories/shared'
    );
  });

  it('summarizes Agent, Harness, Memory, and WorkerPool specs', () => {
    expect(
      specSummary({
        apiVersion: 'api.kagent.dev/v1alpha3',
        kind: 'Agent',
        metadata: { name: 'assistant' },
        spec: { template: { ref: { name: 'shared' } }, harnessRef: { name: 'kagent-default' } },
      })
    ).toEqual(
      expect.arrayContaining([
        { label: 'Template', value: 'ref/shared' },
        { label: 'Harness', value: 'kagent-default' },
      ])
    );
    expect(
      specSummary({
        apiVersion: 'ate.dev/v1',
        kind: 'WorkerPool',
        metadata: { name: 'default' },
        spec: { replicas: 2, workerImage: 'ateworker', sandboxClasses: [{ name: 'gvisor' }] },
        status: { readyReplicas: 2 },
      }).find(row => row.label === 'Sandbox class')?.value
    ).toBe('gvisor');
    expect(
      specSummary({
        apiVersion: 'kagent.dev/v1alpha1',
        kind: 'Memory',
        metadata: { name: 'shared' },
        spec: { provider: 'Pinecone', pinecone: { indexHost: 'memory.example.com' } },
      })
    ).toEqual(
      expect.arrayContaining([
        { label: 'Provider', value: 'Pinecone' },
        { label: 'Index host', value: 'memory.example.com' },
      ])
    );
  });

  it('reads Ready and Accepted conditions', () => {
    expect(
      readyLabel({
        apiVersion: 'api.kagent.dev/v1alpha3',
        kind: 'Agent',
        metadata: { name: 'a' },
        status: { conditions: [{ type: 'Ready', status: 'True' }] },
      })
    ).toBe('True');
  });

  it('intersects Headlamp’s namespace filter with accessible namespaces', () => {
    expect(resolveQueryNamespaces(['team-a'], ['team-a', 'team-b', 'other'])).toEqual(['team-a']);
    expect(resolveQueryNamespaces([], ['team-b', 'team-a'])).toEqual(['team-a', 'team-b']);
  });

  it('normalizes the same-origin proxy path', () => {
    expect(normalizeProxyBase(undefined)).toBe('/kagent-api');
    expect(normalizeProxyBase('/kagent-api/')).toBe('/kagent-api');
    expect(() => normalizeProxyBase('https://example.invalid')).toThrow(/start with \//);
  });

  it('records Memory API candidates for 1.0 and legacy kagent clusters', () => {
    expect(memoryApiCandidates[0]).toEqual({ group: 'api.kagent.dev', version: 'v1alpha3' });
    expect(memoryApiCandidates.map(item => item.group)).toContain('kagent.dev');
  });
});

describe('RBAC gating', () => {
  it('requires update on agents for chat and still allows read-only inspection', () => {
    expect(chatAccess({ get: true, update: true })).toBe('chat');
    expect(chatAccess({ get: true, update: false })).toBe('readonly');
    expect(chatAccess({ get: false, update: false })).toBe('denied');
  });

  it('shows write controls only when SelfSubjectAccessReview allows the verb', () => {
    expect(writeControlsAllowed({ create: true, update: true, delete: true })).toEqual({
      create: true,
      update: true,
      delete: true,
    });
    expect(writeControlsAllowed({ create: false, update: false, delete: false })).toEqual({
      create: false,
      update: false,
      delete: false,
    });
    expect(writeControlsAllowed({ update: true })).toEqual({
      create: false,
      update: true,
      delete: false,
    });
  });
});
