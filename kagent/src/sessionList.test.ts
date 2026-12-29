import { describe, expect, it } from 'vitest';
import {
  sessionLabel,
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

  it('keeps a stable newest-first order when timestamps are missing', () => {
    expect(
      sortSessionsNewestFirst([
        { id: 'a' },
        { id: 'c' },
        { id: 'b' },
      ]).map(item => item.id)
    ).toEqual(['c', 'b', 'a']);
  });
});
