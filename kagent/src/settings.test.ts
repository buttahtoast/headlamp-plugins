import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROXY_BASE,
  DEFAULT_RUNTIME_MODE,
  normalizeProxyBase,
  normalizeRuntimeMode,
} from './model';

describe('settings fallback', () => {
  it('defaults to subresources.kagent.dev/v1alpha3 through the Headlamp cluster proxy', () => {
    expect(DEFAULT_RUNTIME_MODE).toBe('subresources');
    expect(normalizeRuntimeMode(undefined)).toBe('subresources');
    expect(normalizeRuntimeMode('')).toBe('subresources');
  });

  it('switches to a same-origin reverse proxy path when configured', () => {
    expect(normalizeRuntimeMode('proxy')).toBe('proxy');
    expect(DEFAULT_PROXY_BASE).toBe('/kagent-api');
    expect(normalizeProxyBase('/kagent-api/')).toBe('/kagent-api');
  });
});
