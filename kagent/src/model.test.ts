import { describe, expect, it } from 'vitest';
import {
  chatAccess,
  normalizeProxyBase,
  normalizeRuntimeMode,
  readyLabel,
  resolveQueryNamespaces,
  resourcePath,
  resources,
  sessionRenameAccess,
  specSummary,
  writeControlsAllowed,
} from './model';

describe('CRD helpers', () => {
  it('builds namespaced and cluster-scoped API paths', () => {
    expect(resourcePath(resources.agents, 'kagent', 'assistant')).toBe(
      '/apis/api.kagent.dev/v1alpha3/namespaces/kagent/agents/assistant'
    );
    expect(resourcePath(resources.sandboxconfigs)).toBe('/apis/ate.dev/v1/sandboxconfigs');
    expect(resourcePath(resources.workerpools, 'team-a', 'tenant-pool')).toBe(
      '/apis/ate.dev/v1/namespaces/team-a/workerpools/tenant-pool'
    );
  });

  it('registers only kagent 1.0.3 and Substrate 1.0 CRDs', () => {
    const plurals = Object.values(resources).map(item => item.plural);
    expect(plurals).toEqual([
      'agents',
      'agenttemplates',
      'harnesses',
      'modelconfigs',
      'egresspolicies',
      'remotemcpservers',
      'workerpools',
      'sandboxconfigs',
    ]);
    expect(plurals).not.toContain('memories');
    expect(plurals).not.toContain('sandboxes');
    expect(resources.sandboxconfigs.group).toBe('ate.dev');
    expect(resources.workerpools.group).toBe('ate.dev');
  });

  it('summarizes Agent, Harness memory config, and WorkerPool specs', () => {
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
        apiVersion: 'api.kagent.dev/v1alpha3',
        kind: 'Harness',
        metadata: { name: 'tenant-harness' },
        spec: {
          kagent: { memory: { modelConfigRef: { name: 'embedding-model-config' } } },
          substrate: { workerPoolRef: { name: 'tenant-pool' } },
        },
      }).find(row => row.label === 'Memory model')?.value
    ).toBe('embedding-model-config');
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

  it('defaults runtime mode to the aggregated subresources API', () => {
    expect(normalizeRuntimeMode(undefined)).toBe('subresources');
    expect(normalizeRuntimeMode('proxy')).toBe('proxy');
    expect(normalizeRuntimeMode('other')).toBe('subresources');
  });
});

describe('RBAC gating', () => {
  it('requires update on agents and create on agents/chat in subresources mode', () => {
    expect(chatAccess({ get: true, update: true, chatCreate: true, mode: 'subresources' })).toBe(
      'chat'
    );
    expect(chatAccess({ get: true, update: true, chatCreate: false, mode: 'subresources' })).toBe(
      'readonly'
    );
    expect(chatAccess({ get: true, update: false, chatCreate: true, mode: 'subresources' })).toBe(
      'readonly'
    );
    expect(chatAccess({ get: true, update: false, mode: 'proxy' })).toBe('readonly');
    expect(chatAccess({ get: true, update: true, mode: 'proxy' })).toBe('chat');
    expect(chatAccess({ get: false, update: false })).toBe('denied');
  });

  it('requires Agent update permission to rename a session', () => {
    expect(sessionRenameAccess({ update: true, sessionsCreate: true, mode: 'subresources' })).toBe(
      true
    );
    expect(sessionRenameAccess({ update: true, sessionsCreate: false, mode: 'subresources' })).toBe(
      false
    );
    expect(sessionRenameAccess({ update: false, sessionsCreate: true, mode: 'subresources' })).toBe(
      false
    );
    expect(sessionRenameAccess({ update: true, mode: 'proxy' })).toBe(true);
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
