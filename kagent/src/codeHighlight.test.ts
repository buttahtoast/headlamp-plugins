import { describe, expect, it } from 'vitest';
import { highlightCode } from './codeHighlight';

describe('code highlighting', () => {
  it('marks bash commands, flags stay plain, and comments', () => {
    expect(highlightCode('kubectl get agents # list', 'bash')).toEqual([
      { kind: 'command', text: 'kubectl' },
      { kind: 'plain', text: ' get agents ' },
      { kind: 'comment', text: '# list' },
    ]);
  });

  it('marks JSON strings and literals', () => {
    expect(highlightCode('{"ready": true}', 'json')).toEqual([
      { kind: 'plain', text: '{' },
      { kind: 'string', text: '"ready"' },
      { kind: 'plain', text: ': ' },
      { kind: 'keyword', text: 'true' },
      { kind: 'plain', text: '}' },
    ]);
  });
});
