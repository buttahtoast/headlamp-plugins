import { describe, expect, it } from 'vitest';
import {
  normalizeSessionName,
  sanitizeSessionNameInput,
  sessionLabel,
  sessionRenameRequest,
  sessionsFromResponse,
  sessionTimeLabel,
  sortSessionsNewestFirst,
} from './sessionList';

describe('chat session sidebar list', () => {
  it('sorts sessions newest first and labels unnamed sessions with a short id', () => {
    const { sessions } = sessionsFromResponse({
      sessions: [
        {
          id: 'aaaaaaaa-1111-4111-8111-111111111111',
          updatedAt: '2026-12-29T08:00:00Z',
        },
        {
          id: 'bbbbbbbb-2222-4222-8222-222222222222',
          name: 'Morning check',
          updated_at: '2026-12-29T10:00:00Z',
        },
      ],
    });
    expect(sessions.map(item => item.id)).toEqual([
      'bbbbbbbb-2222-4222-8222-222222222222',
      'aaaaaaaa-1111-4111-8111-111111111111',
    ]);
    expect(sessionLabel(sessions[0])).toBe('Morning check');
    expect(sessionLabel(sessions[1])).toBe('aaaaaaaa…');
    expect(sessionTimeLabel(sessions[0])).not.toBe('');
  });

  it('labels unnamed sessions from the first user message before falling back to a short id', () => {
    expect(
      sessionLabel({
        id: '55555555-5555-4555-8555-555555555555',
        firstUserMessage: 'List pods in this namespace',
      })
    ).toBe('List pods in this namespace');
    expect(
      sessionLabel({
        id: '55555555-5555-4555-8555-555555555555',
        name: 'Morning check',
        firstUserMessage: 'List pods in this namespace',
      })
    ).toBe('Morning check');
    expect(
      sessionLabel({
        id: '55555555-5555-4555-8555-555555555555',
        firstUserMessage:
          'Please summarize every Ready condition on this Agent and list the related Harness',
      })
    ).toMatch(/…$/);
  });

  it('builds the kagent 1.0.3 UpdateSessionName Connect JSON body', () => {
    expect(sessionRenameRequest('11111111-1111-4111-8111-111111111111', 'Ops review')).toEqual({
      sessionId: '11111111-1111-4111-8111-111111111111',
      name: 'Ops review',
    });
    expect(normalizeSessionName('  Ops review  ')).toEqual({ name: 'Ops review' });
    expect(normalizeSessionName('')).toEqual({ name: '' });
    expect(normalizeSessionName('x'.repeat(201)).name).toHaveLength(200);
    expect(normalizeSessionName('Ops\u0007 review')).toEqual({ name: 'Ops review' });
    expect(sanitizeSessionNameInput(`  ${'n'.repeat(210)}\u0001`)).toHaveLength(200);
  });

  it('keeps a stable newest-first order when timestamps are missing', () => {
    expect(
      sortSessionsNewestFirst([{ id: 'a' }, { id: 'c' }, { id: 'b' }]).map(item => item.id)
    ).toEqual(['c', 'b', 'a']);
  });
});
