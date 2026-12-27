import { describe, expect, it } from 'vitest';
import {
  chatAccess,
  isTenantSystemNamespace,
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
  });

  it('summarizes Agent, Harness, and WorkerPool specs', () => {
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

  it('keeps tenant-system namespaces and intersects the Headlamp filter', () => {
    expect(
      isTenantSystemNamespace({ metadata: { labels: { 'buttah.io/tenant-system': 'true' } } })
    ).toBe(true);
    expect(resolveQueryNamespaces(['team-a'], ['team-a', 'team-a-system', 'other'])).toEqual([
      'team-a',
    ]);
    expect(resolveQueryNamespaces([], ['team-a-system', 'team-a'])).toEqual([
      'team-a',
      'team-a-system',
    ]);
  });

  it('normalizes the same-origin proxy path', () => {
    expect(normalizeProxyBase(undefined)).toBe('/kagent-api');
    expect(normalizeProxyBase('/kagent-api/')).toBe('/kagent-api');
    expect(() => normalizeProxyBase('https://example.invalid')).toThrow(/start with \//);
  });
});

describe('RBAC gating', () => {
  it('requires update on agents for chat and still allows read-only inspection', () => {
    expect(chatAccess({ get: true, update: true })).toBe('chat');
    expect(chatAccess({ get: true, update: false })).toBe('readonly');
    expect(chatAccess({ get: false, update: false })).toBe('denied');
  });

  it('hides write controls for platform-managed resources even when RBAC allows them', () => {
    expect(
      writeControlsAllowed(resources.agents, { create: true, update: true, delete: true })
    ).toEqual({
      create: true,
      update: true,
      delete: true,
    });
    expect(
      writeControlsAllowed(resources.harnesses, { create: true, update: true, delete: true })
    ).toEqual({
      create: false,
      update: false,
      delete: false,
    });
    expect(writeControlsAllowed(resources.workerpools, { update: true })).toEqual({
      create: false,
      update: false,
      delete: false,
    });
  });
});
