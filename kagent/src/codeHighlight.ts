export type CodeTokenKind = 'plain' | 'keyword' | 'string' | 'comment' | 'number' | 'command';

export interface CodeToken {
  kind: CodeTokenKind;
  text: string;
}

const KEYWORDS: Record<string, string[]> = {
  bash: [
    'if',
    'then',
    'else',
    'elif',
    'fi',
    'for',
    'while',
    'do',
    'done',
    'case',
    'esac',
    'in',
    'function',
    'return',
    'export',
    'local',
  ],
  sh: [],
  json: ['true', 'false', 'null'],
  yaml: ['true', 'false', 'null', 'yes', 'no'],
  yml: ['true', 'false', 'null', 'yes', 'no'],
  js: [
    'const',
    'let',
    'var',
    'function',
    'return',
    'if',
    'else',
    'for',
    'while',
    'async',
    'await',
    'import',
    'from',
    'export',
  ],
  ts: [
    'const',
    'let',
    'var',
    'function',
    'return',
    'if',
    'else',
    'for',
    'while',
    'async',
    'await',
    'import',
    'from',
    'export',
    'type',
    'interface',
  ],
};

KEYWORDS.sh = KEYWORDS.bash;

function languageKey(language?: string) {
  return (language || '').trim().toLowerCase();
}

function push(tokens: CodeToken[], kind: CodeTokenKind, text: string) {
  if (!text) return;
  const last = tokens[tokens.length - 1];
  if (last && last.kind === kind) last.text += text;
  else tokens.push({ kind, text });
}

export function highlightCode(code: string, language?: string): CodeToken[] {
  const lang = languageKey(language);
  const keywords = new Set(KEYWORDS[lang] || []);
  const tokens: CodeToken[] = [];
  const hashComment = lang === 'bash' || lang === 'sh' || lang === 'yaml' || lang === 'yml';
  const slashComment = lang === 'js' || lang === 'ts' || lang === 'json';
  let index = 0;
  let atLineStart = true;

  while (index < code.length) {
    const char = code[index];
    const next = code[index + 1];

    if (char === '\n') {
      push(tokens, 'plain', char);
      index += 1;
      atLineStart = true;
      continue;
    }

    if (hashComment && char === '#') {
      const end = code.indexOf('\n', index);
      push(tokens, 'comment', end === -1 ? code.slice(index) : code.slice(index, end));
      index = end === -1 ? code.length : end;
      continue;
    }

    if (slashComment && char === '/' && next === '/') {
      const end = code.indexOf('\n', index);
      push(tokens, 'comment', end === -1 ? code.slice(index) : code.slice(index, end));
      index = end === -1 ? code.length : end;
      continue;
    }

    if (char === '"' || char === "'" || char === '`') {
      let end = index + 1;
      while (end < code.length) {
        if (code[end] === '\\') {
          end += 2;
          continue;
        }
        if (code[end] === char) {
          end += 1;
          break;
        }
        end += 1;
      }
      push(tokens, 'string', code.slice(index, end));
      index = end;
      atLineStart = false;
      continue;
    }

    if (/[0-9]/.test(char) && (index === 0 || !/[A-Za-z0-9_]/.test(code[index - 1]))) {
      let end = index + 1;
      while (end < code.length && /[0-9.]/.test(code[end])) end += 1;
      push(tokens, 'number', code.slice(index, end));
      index = end;
      atLineStart = false;
      continue;
    }

    if (/[A-Za-z_]/.test(char)) {
      let end = index + 1;
      while (end < code.length && /[A-Za-z0-9_-]/.test(code[end])) end += 1;
      const word = code.slice(index, end);
      if (keywords.has(word)) push(tokens, 'keyword', word);
      else if ((lang === 'bash' || lang === 'sh') && atLineStart) push(tokens, 'command', word);
      else push(tokens, 'plain', word);
      index = end;
      atLineStart = false;
      continue;
    }

    push(tokens, 'plain', char);
    index += 1;
    atLineStart = false;
  }

  return tokens;
}
