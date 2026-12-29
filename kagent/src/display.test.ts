import { describe, expect, it } from 'vitest';
import {
  decodeCreator,
  humanizeEnum,
  looksLikeHash,
  readyDisplay,
  runtimeStateLabel,
  shortenId,
  statusTone,
  yamlForDisplay,
} from './display';

describe('runtime presentation', () => {
  it('turns protobuf runtime enums into readable labels', () => {
    expect(humanizeEnum('RUNTIME_STATE_READY')).toBe('Ready');
    expect(runtimeStateLabel('RUNTIME_STATE_READY')).toBe('Ready');
    expect(runtimeStateLabel('TASK_STATE_COMPLETED')).toBe('Completed');
    expect(runtimeStateLabel('CHECKPOINT_STATE_READY')).toBe('Ready');
    expect(readyDisplay('True')).toBe('Ready');
    expect(readyDisplay('False')).toBe('Not ready');
    expect(readyDisplay('gpt-4o-mini')).toBe('gpt-4o-mini');
    expect(readyDisplay('v1')).toBe('v1');
    expect(statusTone('RUNTIME_STATE_READY')).toBe('success');
    expect(statusTone('TASK_STATE_FAILED')).toBe('error');
    expect(statusTone('TASK_STATE_WORKING')).toBe('warning');
  });

  it('shortens hashes and UUIDs for dense tables', () => {
    expect(looksLikeHash('b023e04281da9167fff3d434a5a831aebe5df96348066e0eb1843c72e1e829d')).toBe(
      true
    );
    expect(shortenId('01a2c149-19ef-75f5-b546-ee36cd58375d')).toBe('01a2c149-19e…');
    expect(shortenId('short')).toBe('short');
  });

  it('decodes base64 creator identities to a readable subject', () => {
    const authority = Buffer.from('trusted-proxy:https://auth.example.com/realms/demo').toString(
      'base64url'
    );
    const subject = Buffer.from('user@example.com').toString('base64url');
    expect(decodeCreator('admin@kagent.dev')).toEqual({
      display: 'admin@kagent.dev',
      detail: 'admin@kagent.dev',
      decoded: false,
    });
    const principal = `${authority}.${subject}`;
    expect(principal.length).toBeGreaterThan(24);
    expect(decodeCreator(principal)).toEqual({
      display: 'user@example.com',
      detail: 'trusted-proxy:https://auth.example.com/realms/demo · user@example.com',
      decoded: true,
    });
  });

  it('strips managedFields from YAML display copies', () => {
    expect(
      yamlForDisplay({
        metadata: { name: 'assistant', managedFields: [{ manager: 'kubectl' }] },
      })
    ).toEqual({ metadata: { name: 'assistant' } });
  });
});
