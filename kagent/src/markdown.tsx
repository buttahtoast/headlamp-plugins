import { Box, Link, Typography } from '@mui/material';
import { ReactNode } from 'react';

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith('`')) {
      nodes.push(
        <Box
          key={key++}
          component="code"
          sx={{
            px: 0.5,
            py: 0.1,
            borderRadius: 0.5,
            bgcolor: 'action.hover',
            fontFamily: 'monospace',
            fontSize: '0.85em',
          }}
        >
          {token.slice(1, -1)}
        </Box>
      );
    } else if (token.startsWith('**')) {
      nodes.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('*')) {
      nodes.push(<em key={key++}>{token.slice(1, -1)}</em>);
    } else {
      nodes.push(
        <Link key={key++} href={match[3]} target="_blank" rel="noopener noreferrer">
          {match[2]}
        </Link>
      );
    }
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export function SafeMarkdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let index = 0;
  let key = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line.startsWith('```')) {
      const language = line.slice(3).trim();
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].startsWith('```')) {
        code.push(lines[index]);
        index += 1;
      }
      blocks.push(
        <Box
          key={key++}
          sx={{
            my: 1,
            border: 1,
            borderColor: 'divider',
            borderRadius: 1,
            overflow: 'hidden',
            bgcolor: 'action.hover',
          }}
        >
          {language ? (
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block', px: 1.5, pt: 0.75 }}
            >
              {language}
            </Typography>
          ) : null}
          <Box
            component="pre"
            sx={{
              m: 0,
              p: 1.5,
              overflow: 'auto',
              fontSize: 12,
              fontFamily: 'monospace',
              whiteSpace: 'pre',
            }}
          >
            {code.join('\n')}
          </Box>
        </Box>
      );
      index += 1;
      continue;
    }
    if (/^#{1,3} /.test(line)) {
      const level = line.match(/^#+/)?.[0].length || 1;
      blocks.push(
        <Typography
          key={key++}
          variant={level === 1 ? 'subtitle1' : 'subtitle2'}
          sx={{ mt: 1, fontWeight: 600 }}
        >
          {renderInline(line.replace(/^#{1,3} /, ''))}
        </Typography>
      );
      index += 1;
      continue;
    }
    if (/^[-*] /.test(line) || /^\d+\. /.test(line)) {
      const items: string[] = [];
      const ordered = /^\d+\. /.test(line);
      while (index < lines.length && (ordered ? /^\d+\. / : /^[-*] /).test(lines[index])) {
        items.push(lines[index].replace(ordered ? /^\d+\. / : /^[-*] /, ''));
        index += 1;
      }
      blocks.push(
        <Box key={key++} component={ordered ? 'ol' : 'ul'} sx={{ my: 0.5, pl: 3 }}>
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>
              <Typography variant="body2">{renderInline(item)}</Typography>
            </li>
          ))}
        </Box>
      );
      continue;
    }
    if (!line.trim()) {
      index += 1;
      continue;
    }
    const paragraph: string[] = [line];
    index += 1;
    while (
      index < lines.length &&
      lines[index].trim() &&
      !lines[index].startsWith('```') &&
      !/^#{1,3} /.test(lines[index]) &&
      !/^[-*] /.test(lines[index]) &&
      !/^\d+\. /.test(lines[index])
    ) {
      paragraph.push(lines[index]);
      index += 1;
    }
    blocks.push(
      <Typography key={key++} variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
        {renderInline(paragraph.join('\n'))}
      </Typography>
    );
  }
  return <Box>{blocks}</Box>;
}

export function markdownContainsRawHtml(text: string) {
  return /<\/?[a-z][\s\S]*>/i.test(text);
}
