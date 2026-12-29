import {
  type AppendMessage,
  AssistantRuntimeProvider,
  AuiIf,
  ComposerPrimitive,
  ErrorPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  type ToolCallMessagePartProps,
  useAuiState,
  useExternalStoreRuntime,
} from '@assistant-ui/react';
import {
  type CodeHeaderProps,
  MarkdownTextPrimitive,
  type SyntaxHighlighterProps,
} from '@assistant-ui/react-markdown';
import { Icon } from '@iconify/react';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import remarkGfm from 'remark-gfm';
import { AgentCard, fetchAgentCard, listSessionTasks, streamChat } from './a2a';
import {
  applyChatEvents,
  chatPageHref,
  clearChatSession,
  conversationContextId,
  ConversationTurn,
  finishConversationTurn,
  readChatSession,
  startConversationTurn,
  statusColor,
  statusIsProminent,
  toolStatusLabel,
  writeChatSession,
  writeLastChatAgent,
} from './chat';
import { highlightCode } from './codeHighlight';
import {
  chatAccess,
  chatDeniedMessage,
  errorMessage,
  Manifest,
  sessionRenameAccess,
} from './model';
import { conversationFromTasks } from './sessionHistory';
import {
  AgentSession,
  normalizeSessionName,
  sanitizeSessionNameInput,
  SESSION_NAME_MAX_LENGTH,
  sessionLabel,
  sessionTimeLabel,
  shortSessionId,
} from './sessionList';
import {
  listAgentSessions,
  loadUnnamedSessionPreviews,
  updateSessionName,
  withSessionPreviews,
} from './sessions';
import { currentRuntimeMode } from './settings';
import { conversationToThreadMessages, taskStatusFromMessage } from './threadMessages';
import { RuntimeClient } from './transport';

const THREAD_MAX_WIDTH = 720;

function appendText(message: AppendMessage) {
  return message.content
    .filter((part): part is { type: 'text'; text: string } => part.type === 'text')
    .map(part => part.text)
    .join('')
    .trim();
}

function AgentCardHeader({
  card,
  fallbackName,
  loading,
  compact,
}: {
  card?: AgentCard;
  fallbackName: string;
  loading: boolean;
  compact?: boolean;
}) {
  if (loading && !card) {
    return (
      <Stack direction="row" spacing={1} alignItems="center" sx={{ py: 0.5 }}>
        <CircularProgress size={16} />
        <Typography variant="body2" color="text.secondary">
          Loading agent card…
        </Typography>
      </Stack>
    );
  }
  if (!card) return null;
  if (compact) {
    return (
      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
        <Chip
          size="small"
          variant="outlined"
          color={card.capabilities?.streaming ? 'success' : 'default'}
          label={card.capabilities?.streaming ? 'Streaming' : 'No streaming'}
        />
        {(card.skills || []).slice(0, 3).map(skill => (
          <Chip key={skill.id || skill.name} size="small" label={skill.name || skill.id} />
        ))}
        <Typography variant="body2" color="text.secondary" noWrap sx={{ minWidth: 0, flex: 1 }}>
          {card.description || 'No description'}
        </Typography>
      </Stack>
    );
  }
  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
      <Accordion
        disableGutters
        elevation={0}
        sx={{ bgcolor: 'transparent', '&:before': { display: 'none' } }}
      >
        <AccordionSummary expandIcon={<Typography variant="caption">Details</Typography>}>
          <Stack spacing={0.5} sx={{ width: '100%', pr: 1 }}>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
              <Typography variant="subtitle1">{card.name || fallbackName}</Typography>
              <Chip
                size="small"
                variant="outlined"
                color={card.capabilities?.streaming ? 'success' : 'default'}
                label={card.capabilities?.streaming ? 'Streaming' : 'No streaming'}
              />
              {(card.skills || []).map(skill => (
                <Chip key={skill.id || skill.name} size="small" label={skill.name || skill.id} />
              ))}
            </Stack>
            <Typography variant="body2" color="text.secondary">
              {card.description || 'No description'}
            </Typography>
          </Stack>
        </AccordionSummary>
        <AccordionDetails>
          <Stack spacing={0.5}>
            <Typography variant="body2">Version: {card.version || '—'}</Typography>
            <Typography variant="body2">
              Input modes: {(card.defaultInputModes || []).join(', ') || '—'}
            </Typography>
            <Typography variant="body2">
              Output modes: {(card.defaultOutputModes || []).join(', ') || '—'}
            </Typography>
            {(card.skills || []).map(skill => (
              <Typography key={skill.id || skill.name} variant="body2" color="text.secondary">
                {skill.name || skill.id}: {skill.description || '—'}
              </Typography>
            ))}
          </Stack>
        </AccordionDetails>
      </Accordion>
    </Box>
  );
}

function ThreadHeader({ title }: { title: string }) {
  return (
    <Box sx={{ px: 1.5, py: 0.75, borderBottom: 1, borderColor: 'divider' }}>
      <Typography variant="subtitle2" noWrap>
        {title}
      </Typography>
    </Box>
  );
}

function CodeHeader({ language, code }: CodeHeaderProps) {
  const [copied, setCopied] = useState(false);
  return (
    <Box
      className="aui-code-header-root"
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        px: 1.5,
        py: 0.5,
        mt: 1,
        border: 1,
        borderBottom: 0,
        borderColor: 'divider',
        borderRadius: '8px 8px 0 0',
        bgcolor: 'action.hover',
      }}
    >
      <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>
        {language || 'text'}
      </Typography>
      <IconButton
        size="small"
        aria-label={copied ? 'Copied' : 'Copy code'}
        onClick={async () => {
          if (!code) return;
          await navigator.clipboard.writeText(code);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        }}
      >
        <Icon icon={copied ? 'mdi:check' : 'mdi:content-copy'} width={16} height={16} />
      </IconButton>
    </Box>
  );
}

function SyntaxHighlighter({ language, code, components }: SyntaxHighlighterProps) {
  const tokens = highlightCode(code, language);
  const Pre = components.Pre;
  const Code = components.Code;
  return (
    <Pre>
      <Code>
        {tokens.map((token, index) => (
          <Box
            key={`${token.kind}-${index}`}
            component="span"
            sx={{
              color:
                token.kind === 'comment'
                  ? 'text.secondary'
                  : token.kind === 'string'
                  ? 'success.main'
                  : token.kind === 'keyword' || token.kind === 'command'
                  ? 'info.main'
                  : token.kind === 'number'
                  ? 'warning.main'
                  : 'text.primary',
              fontStyle: token.kind === 'comment' ? 'italic' : 'normal',
            }}
          >
            {token.text}
          </Box>
        ))}
      </Code>
    </Pre>
  );
}

function MarkdownText() {
  return (
    <Box
      sx={{
        '& .aui-md-h1, & .aui-md-h2, & .aui-md-h3, & h1, & h2, & h3': {
          fontWeight: 600,
          mt: 1,
          mb: 0.5,
          fontSize: '0.95rem',
        },
        '& p': { m: 0, mb: 0.75, fontSize: '0.875rem', lineHeight: 1.55 },
        '& ul, & ol': { my: 0.5, pl: 3 },
        '& li': { fontSize: '0.875rem' },
        '& a': { color: 'primary.main' },
        '& code': {
          fontFamily: 'monospace',
          fontSize: '0.8rem',
          bgcolor: 'action.hover',
          px: 0.5,
          borderRadius: 0.5,
        },
        '& pre': {
          m: 0,
          mb: 1,
          p: 1.5,
          overflow: 'auto',
          bgcolor: 'action.hover',
          border: 1,
          borderColor: 'divider',
          borderRadius: '0 0 8px 8px',
        },
        '& pre code': { bgcolor: 'transparent', p: 0 },
      }}
    >
      <MarkdownTextPrimitive
        remarkPlugins={[remarkGfm]}
        smooth={false}
        components={{ CodeHeader, SyntaxHighlighter }}
      />
    </Box>
  );
}

function ToolCallRow({ toolName, args, result, status }: ToolCallMessagePartProps) {
  const [open, setOpen] = useState(false);
  const running = status?.type === 'running' || result === undefined;
  const label = toolStatusLabel(running ? 'running' : 'completed');
  return (
    <Box sx={{ my: 0.75 }}>
      <Box
        component="button"
        type="button"
        aria-expanded={open}
        aria-label={open ? `Hide ${toolName} details` : `Show ${toolName} details`}
        onClick={() => setOpen(value => !value)}
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          width: '100%',
          p: 0,
          border: 0,
          bgcolor: 'transparent',
          color: 'text.secondary',
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        <Icon
          icon={running ? 'mdi:loading' : 'mdi:wrench-outline'}
          width={16}
          height={16}
          aria-hidden
        />
        <Typography variant="body2" sx={{ fontFamily: 'monospace', color: 'text.primary' }}>
          {toolName}
        </Typography>
        <Typography
          variant="caption"
          color={label === 'Completed' ? 'text.secondary' : 'info.main'}
        >
          {label}
        </Typography>
        <Box sx={{ flex: 1 }} />
        <Icon icon={open ? 'mdi:chevron-up' : 'mdi:chevron-down'} width={18} height={18} />
      </Box>
      <Collapse in={open}>
        <Box
          component="pre"
          sx={{
            m: 0,
            mt: 0.75,
            ml: 3,
            p: 1,
            bgcolor: 'action.hover',
            borderRadius: 1,
            fontSize: 12,
            overflow: 'auto',
          }}
        >
          {JSON.stringify(result ?? args, null, 2)}
        </Box>
      </Collapse>
    </Box>
  );
}

function UserMessage() {
  return (
    <MessagePrimitive.Root>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 2 }}>
        <Box
          sx={{
            maxWidth: '80%',
            px: 1.75,
            py: 1,
            borderRadius: 2,
            bgcolor: 'action.selected',
            color: 'text.primary',
          }}
        >
          <MessagePrimitive.Parts />
        </Box>
      </Box>
    </MessagePrimitive.Root>
  );
}

function TurnStatus() {
  const status = useAuiState(state => taskStatusFromMessage(state.message));
  const running = useAuiState(state => state.message.status?.type === 'running');
  if (!status && !running) return null;
  if (!statusIsProminent(status) && !running) {
    return (
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
        {status}
      </Typography>
    );
  }
  return (
    <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mb: 0.75 }}>
      {running && <CircularProgress size={12} />}
      {status && <Chip size="small" color={statusColor(status)} label={status} />}
    </Stack>
  );
}

function AssistantMessage() {
  const error = useAuiState(state => state.message.metadata?.custom?.error);
  return (
    <MessagePrimitive.Root>
      <Box sx={{ mb: 2.5 }}>
        <TurnStatus />
        <MessagePrimitive.Parts
          components={{
            Text: MarkdownText,
            tools: { Fallback: ToolCallRow },
          }}
        />
        <AuiIf
          condition={state =>
            state.message.status?.type === 'running' &&
            state.message.content.every(part => part.type !== 'text' || !part.text)
          }
        >
          <Typography variant="body2" color="text.secondary">
            Waiting for the agent response…
          </Typography>
        </AuiIf>
        {typeof error === 'string' && error ? (
          <Alert severity="error" sx={{ mt: 1 }}>
            <ErrorPrimitive.Message />
            {error}
          </Alert>
        ) : null}
      </Box>
    </MessagePrimitive.Root>
  );
}

function EmptyState({
  gated,
  skills,
}: {
  gated: boolean;
  skills: { id?: string; name?: string; description?: string }[];
}) {
  return (
    <Stack
      spacing={1.5}
      alignItems="center"
      justifyContent="center"
      sx={{ minHeight: 220, px: 2, textAlign: 'center' }}
    >
      <Typography variant="h6">Start a conversation</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 420 }}>
        {gated
          ? 'You can inspect this agent card. Sending messages requires chat permission.'
          : 'Send a message to start a conversation with this agent.'}
      </Typography>
      {!gated && skills.length > 0 && (
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap justifyContent="center">
          {skills.map(skill => {
            const prompt = skill.name || skill.id || '';
            if (!prompt) return null;
            return (
              <ThreadPrimitive.Suggestion key={skill.id || prompt} prompt={prompt} send asChild>
                <Button size="small" variant="outlined">
                  {prompt}
                </Button>
              </ThreadPrimitive.Suggestion>
            );
          })}
        </Stack>
      )}
    </Stack>
  );
}

function Composer({ gated }: { gated: boolean }) {
  return (
    <ComposerPrimitive.Root>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'flex-end',
          gap: 1,
          px: 1.25,
          py: 0.75,
          border: 1,
          borderColor: 'divider',
          borderRadius: 3,
          bgcolor: 'background.paper',
        }}
      >
        <Box
          sx={{
            flex: 1,
            '& textarea': {
              width: '100%',
              minHeight: 40,
              maxHeight: 144,
              resize: 'none',
              boxSizing: 'border-box',
              px: 0.5,
              py: 0.75,
              border: 0,
              outline: 'none',
              bgcolor: 'transparent',
              color: 'text.primary',
              font: 'inherit',
            },
          }}
        >
          <ComposerPrimitive.Input placeholder="Message the agent" rows={1} disabled={gated} />
        </Box>
        <AuiIf condition={state => state.thread.isRunning}>
          <ComposerPrimitive.Cancel asChild>
            <IconButton aria-label="Stop" color="primary" size="small">
              <Icon icon="mdi:stop" width={18} height={18} />
            </IconButton>
          </ComposerPrimitive.Cancel>
        </AuiIf>
        <AuiIf condition={state => !state.thread.isRunning}>
          <ComposerPrimitive.Send asChild>
            <IconButton aria-label="Send" color="primary" size="small">
              <Icon icon="mdi:arrow-up" width={18} height={18} />
            </IconButton>
          </ComposerPrimitive.Send>
        </AuiIf>
      </Box>
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ display: 'block', mt: 0.5, px: 0.5 }}
      >
        {gated
          ? 'Chat is unavailable for this account.'
          : 'Enter to send, Shift+Enter for a newline'}
      </Typography>
    </ComposerPrimitive.Root>
  );
}

function SessionSidebar({
  sessions,
  activeId,
  loading,
  error,
  canRename,
  onSelect,
  onNewSession,
  onRename,
}: {
  sessions: AgentSession[];
  activeId?: string;
  loading: boolean;
  error: string;
  canRename: boolean;
  onSelect: (sessionId: string) => void;
  onNewSession: () => void;
  onRename: (session: AgentSession) => void;
}) {
  return (
    <Box
      className="kagent-chat-sessions"
      sx={{
        width: 260,
        flexShrink: 0,
        border: 1,
        borderColor: 'divider',
        borderRadius: 1,
        bgcolor: 'background.paper',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
      }}
    >
      <Stack
        direction="row"
        alignItems="center"
        spacing={1}
        sx={{ px: 1.5, py: 1, borderBottom: 1, borderColor: 'divider' }}
      >
        <Typography variant="subtitle2" sx={{ flex: 1 }}>
          Sessions
        </Typography>
        <Button size="small" onClick={onNewSession}>
          New session
        </Button>
      </Stack>
      {loading && (
        <Stack direction="row" spacing={1} alignItems="center" sx={{ px: 1.5, py: 1 }}>
          <CircularProgress size={14} />
          <Typography variant="caption" color="text.secondary">
            Loading sessions…
          </Typography>
        </Stack>
      )}
      {error && (
        <Typography variant="caption" color="warning.main" sx={{ px: 1.5, py: 1 }}>
          {error}
        </Typography>
      )}
      <List dense disablePadding sx={{ overflowY: 'auto', flex: 1 }}>
        {sessions.map(session => {
          const selected = session.id === activeId || session.contextId === activeId;
          const time = sessionTimeLabel(session);
          return (
            <ListItemButton
              key={session.id}
              selected={selected}
              onClick={() => onSelect(session.contextId || session.id)}
              sx={{
                alignItems: 'flex-start',
                borderLeft: 2,
                borderColor: selected ? 'primary.main' : 'transparent',
                pr: canRename ? 0.5 : 2,
              }}
            >
              <ListItemText
                primary={sessionLabel(session)}
                secondary={time || shortSessionId(session.id)}
                primaryTypographyProps={{ noWrap: true, fontWeight: selected ? 600 : 400 }}
                secondaryTypographyProps={{ noWrap: true }}
              />
              {canRename && (
                <IconButton
                  size="small"
                  aria-label={`Rename ${sessionLabel(session)}`}
                  onClick={event => {
                    event.stopPropagation();
                    onRename(session);
                  }}
                  sx={{ mt: 0.25 }}
                >
                  <Icon icon="mdi:pencil-outline" width={16} height={16} />
                </IconButton>
              )}
            </ListItemButton>
          );
        })}
        {!loading && !sessions.length && (
          <Typography variant="body2" color="text.secondary" sx={{ px: 1.5, py: 1.5 }}>
            No sessions yet.
          </Typography>
        )}
      </List>
    </Box>
  );
}

function AgentThread({
  gated,
  skills,
}: {
  gated: boolean;
  skills: { id?: string; name?: string; description?: string }[];
}) {
  const empty = useAuiState(state => state.thread.isEmpty);
  return (
    <ThreadPrimitive.Root style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          flex: 1,
          minHeight: 0,
          bgcolor: 'background.default',
          '& .kagent-chat-footer': {
            bgcolor: 'background.default',
          },
        }}
      >
        <ThreadPrimitive.Viewport
          style={{
            flex: 1,
            overflowY: 'auto',
            minHeight: 0,
          }}
        >
          <Box
            sx={{
              mx: 'auto',
              width: '100%',
              maxWidth: THREAD_MAX_WIDTH,
              minHeight: '100%',
              display: 'flex',
              flexDirection: 'column',
              px: 2,
              pt: 2,
              justifyContent: empty ? 'center' : 'flex-start',
            }}
          >
            <AuiIf condition={state => state.thread.isEmpty}>
              <EmptyState gated={gated} skills={skills} />
            </AuiIf>
            <Box sx={{ pb: 2 }}>
              <ThreadPrimitive.Messages>
                {({ message }) =>
                  message.role === 'user' ? <UserMessage /> : <AssistantMessage />
                }
              </ThreadPrimitive.Messages>
            </Box>
            <ThreadPrimitive.ViewportFooter
              className="kagent-chat-footer"
              style={{
                position: 'sticky',
                bottom: 0,
                marginTop: 'auto',
                paddingTop: 8,
                paddingBottom: 8,
              }}
            >
              <Composer gated={gated} />
            </ThreadPrimitive.ViewportFooter>
          </Box>
        </ThreadPrimitive.Viewport>
      </Box>
    </ThreadPrimitive.Root>
  );
}

export function AgentChat({
  item,
  permissions,
  client,
  fullPage,
  initialSessionId,
  onOpenChatPage,
  onSessionChange,
  headerStart,
  headerEnd,
}: {
  item: Manifest;
  permissions: Record<string, boolean>;
  client: RuntimeClient;
  fullPage?: boolean;
  initialSessionId?: string;
  onOpenChatPage?: () => void;
  onSessionChange?: (sessionId?: string) => void;
  headerStart?: ReactNode;
  headerEnd?: ReactNode;
}) {
  const mode = currentRuntimeMode();
  const access = chatAccess({ ...permissions, mode });
  const gated = access !== 'chat';
  const canRename = sessionRenameAccess({ ...permissions, mode });
  const [card, setCard] = useState<AgentCard>();
  const [cardError, setCardError] = useState('');
  const [cardLoading, setCardLoading] = useState(true);
  const [conversation, setConversation] = useState<ConversationTurn[]>([]);
  const [busy, setBusy] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [sessions, setSessions] = useState<AgentSession[]>([]);
  const [sessionsError, setSessionsError] = useState('');
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionRevision, setSessionRevision] = useState(0);
  const [sessionPreviews, setSessionPreviews] = useState<Record<string, string>>({});
  const [renameTarget, setRenameTarget] = useState<AgentSession>();
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [contextId, setContextId] = useState<string | undefined>(
    () =>
      initialSessionId ||
      readChatSession(client.cluster, item.metadata.namespace!, item.metadata.name)
  );
  const abortRef = useRef<AbortController>();
  const contextRef = useRef(contextId);
  contextRef.current = contextId;
  const skipHistoryRef = useRef(false);

  useEffect(() => {
    const abort = new AbortController();
    setCardLoading(true);
    fetchAgentCard(client, item.metadata.namespace!, item.metadata.name, client.token, abort.signal)
      .then(next => {
        setCard(next);
        setCardError('');
      })
      .catch(error => {
        if ((error as { name?: string }).name === 'AbortError' || abort.signal.aborted) return;
        setCardError(errorMessage(error));
      })
      .finally(() => {
        if (!abort.signal.aborted) setCardLoading(false);
      });
    return () => abort.abort();
  }, [client.mode, client.cluster, client.namespace, client.name, client.proxyBase, client.token]);

  useEffect(() => {
    const abort = new AbortController();
    setSessionsLoading(true);
    listAgentSessions(client, abort.signal)
      .then(async next => {
        if (abort.signal.aborted) return;
        setSessions(next);
        setSessionsError('');
        const previews = await loadUnnamedSessionPreviews(client, next, {
          canLoadHistory: !gated,
          signal: abort.signal,
        });
        if (!abort.signal.aborted) setSessionPreviews(previews);
      })
      .catch(error => {
        if ((error as { name?: string }).name === 'AbortError' || abort.signal.aborted) return;
        setSessions([]);
        setSessionPreviews({});
        setSessionsError(errorMessage(error));
      })
      .finally(() => {
        if (!abort.signal.aborted) setSessionsLoading(false);
      });
    return () => abort.abort();
  }, [
    client.mode,
    client.cluster,
    client.namespace,
    client.name,
    client.proxyBase,
    client.token,
    sessionRevision,
    gated,
  ]);

  useEffect(() => {
    if (!initialSessionId) return;
    writeChatSession(
      client.cluster,
      item.metadata.namespace!,
      item.metadata.name,
      initialSessionId
    );
    setContextId(initialSessionId);
  }, [initialSessionId, client.cluster, item.metadata.namespace, item.metadata.name]);

  useEffect(() => {
    if (!contextId) {
      setConversation([]);
      setHistoryError('');
      setHistoryLoading(false);
      return;
    }
    if (skipHistoryRef.current) {
      skipHistoryRef.current = false;
      return;
    }
    if (gated) {
      setHistoryLoading(false);
      return;
    }
    const abort = new AbortController();
    setHistoryLoading(true);
    setHistoryError('');
    listSessionTasks({
      client,
      namespace: item.metadata.namespace!,
      name: item.metadata.name,
      contextId,
      token: client.token,
      signal: abort.signal,
    })
      .then(tasks => {
        if (abort.signal.aborted) return;
        const next = conversationFromTasks(tasks);
        setConversation(next);
        const first = next.map(turn => turn.userText).find(Boolean);
        if (first && contextId) {
          setSessionPreviews(current =>
            current[contextId] ? current : { ...current, [contextId]: first }
          );
        }
      })
      .catch(error => {
        if ((error as { name?: string }).name === 'AbortError' || abort.signal.aborted) return;
        setHistoryError(errorMessage(error));
      })
      .finally(() => {
        if (!abort.signal.aborted) setHistoryLoading(false);
      });
    return () => abort.abort();
  }, [
    contextId,
    client.mode,
    client.cluster,
    client.namespace,
    client.name,
    client.proxyBase,
    client.token,
    item.metadata.namespace,
    item.metadata.name,
    gated,
  ]);

  function rememberContext(next?: string) {
    if (!next) return;
    if (next !== contextRef.current) skipHistoryRef.current = true;
    setContextId(next);
    writeChatSession(client.cluster, item.metadata.namespace!, item.metadata.name, next);
    onSessionChange?.(next);
  }

  function startNewSession() {
    abortRef.current?.abort();
    clearChatSession(client.cluster, item.metadata.namespace!, item.metadata.name);
    setContextId(undefined);
    setConversation([]);
    setHistoryError('');
    onSessionChange?.(undefined);
  }

  function openSession(sessionId: string) {
    if (!sessionId || sessionId === contextRef.current) return;
    abortRef.current?.abort();
    writeChatSession(client.cluster, item.metadata.namespace!, item.metadata.name, sessionId);
    setConversation([]);
    setHistoryError('');
    setContextId(sessionId);
    onSessionChange?.(sessionId);
  }

  async function send(text: string) {
    if (gated || !text) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setConversation(current => [...current, startConversationTurn(text)]);
    try {
      await streamChat({
        client,
        namespace: item.metadata.namespace!,
        name: item.metadata.name,
        text,
        token: client.token,
        contextId: contextRef.current,
        signal: controller.signal,
        onEvent: next => {
          rememberContext(conversationContextId(next));
          setConversation(current => applyChatEvents(current, next));
        },
      });
      setConversation(current => finishConversationTurn(current, 'Completed'));
      setSessionRevision(value => value + 1);
    } catch (error) {
      if ((error as { name?: string }).name === 'AbortError') {
        setConversation(current => finishConversationTurn(current, 'Canceled'));
      } else {
        setConversation(current =>
          applyChatEvents(current, [
            { id: crypto.randomUUID(), role: 'error', text: errorMessage(error) },
          ])
        );
      }
    } finally {
      setBusy(false);
    }
  }

  const labeledSessions = useMemo(
    () => withSessionPreviews(sessions, sessionPreviews),
    [sessions, sessionPreviews]
  );
  const activeSession = labeledSessions.find(
    session => session.id === contextId || session.contextId === contextId
  );
  const threadTitle = activeSession
    ? sessionLabel(activeSession)
    : contextId
    ? sessionLabel({
        id: contextId,
        firstUserMessage: conversation.map(turn => turn.userText).find(Boolean),
      })
    : 'New session';

  async function saveRename() {
    if (!renameTarget || !canRename) return;
    const parsed = normalizeSessionName(renameValue);
    if (parsed.error) {
      setRenameError(parsed.error);
      return;
    }
    setRenameBusy(true);
    setRenameError('');
    try {
      await updateSessionName(client, renameTarget.id, parsed.name);
      setSessions(current =>
        current.map(session =>
          session.id === renameTarget.id ? { ...session, name: parsed.name || undefined } : session
        )
      );
      setRenameTarget(undefined);
      setSessionRevision(value => value + 1);
    } catch (error) {
      setRenameError(errorMessage(error));
    } finally {
      setRenameBusy(false);
    }
  }

  const messages = useMemo(() => conversationToThreadMessages(conversation), [conversation]);
  const runtime = useExternalStoreRuntime({
    isRunning: busy,
    isDisabled: gated || historyLoading,
    messages,
    convertMessage: message => message,
    onNew: async message => {
      await send(appendText(message));
    },
    onCancel: async () => {
      abortRef.current?.abort();
    },
  });

  return (
    <Stack
      spacing={1}
      className="kagent-chat"
      sx={{
        height: fullPage ? '100%' : 'calc(100vh - 220px)',
        minHeight: fullPage ? 0 : 560,
        overflow: 'hidden',
      }}
    >
      {gated && (
        <Alert severity="warning">
          {chatDeniedMessage(item.metadata.namespace, mode)}
          {permissions.get ? ' and its agent card' : ''}.
        </Alert>
      )}
      {cardError && <Alert severity="warning">{cardError}</Alert>}
      {historyError && <Alert severity="warning">{historyError}</Alert>}
      {historyLoading && (
        <Stack direction="row" spacing={1} alignItems="center">
          <CircularProgress size={16} />
          <Typography variant="body2" color="text.secondary">
            Loading session history…
          </Typography>
        </Stack>
      )}
      {!fullPage && onOpenChatPage && (
        <Stack direction="row" justifyContent="flex-end">
          <Button size="small" onClick={onOpenChatPage}>
            Open Chat page
          </Button>
        </Stack>
      )}
      {fullPage ? (
        <Stack spacing={0.75}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
            <Box sx={{ flex: 1, minWidth: 220 }}>{headerStart}</Box>
            {headerEnd}
          </Stack>
          <AgentCardHeader
            card={card}
            fallbackName={item.metadata.name}
            loading={cardLoading}
            compact
          />
        </Stack>
      ) : (
        <AgentCardHeader card={card} fallbackName={item.metadata.name} loading={cardLoading} />
      )}
      <Stack direction="row" spacing={1.25} sx={{ flex: 1, minHeight: 0 }}>
        <SessionSidebar
          sessions={labeledSessions}
          activeId={contextId}
          loading={sessionsLoading}
          error={sessionsError}
          canRename={canRename}
          onSelect={openSession}
          onNewSession={startNewSession}
          onRename={session => {
            setRenameTarget(session);
            setRenameValue(session.name || '');
            setRenameError('');
          }}
        />
        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            border: 1,
            borderColor: 'divider',
            borderRadius: 1,
            overflow: 'hidden',
          }}
        >
          <ThreadHeader title={threadTitle} />
          <Box sx={{ flex: 1, minHeight: 0 }}>
            <AssistantRuntimeProvider runtime={runtime}>
              <AgentThread gated={gated} skills={card?.skills || []} />
            </AssistantRuntimeProvider>
          </Box>
        </Box>
      </Stack>
      <Dialog
        open={Boolean(renameTarget)}
        onClose={() => !renameBusy && setRenameTarget(undefined)}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle>{renameTarget?.name ? 'Rename session' : 'Name session'}</DialogTitle>
        <DialogContent>
          {renameError && (
            <Alert severity="error" sx={{ mb: 1 }}>
              {renameError}
            </Alert>
          )}
          <TextField
            fullWidth
            margin="dense"
            label="Session name"
            value={renameValue}
            inputProps={{ maxLength: SESSION_NAME_MAX_LENGTH }}
            helperText="Leave empty to clear the name. Unnamed sessions use the first user message."
            onChange={event => setRenameValue(sanitizeSessionNameInput(event.target.value))}
            onBlur={() => setRenameValue(current => current.trim())}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void saveRename();
              }
            }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRenameTarget(undefined)} disabled={renameBusy}>
            Cancel
          </Button>
          <Button onClick={() => void saveRename()} disabled={renameBusy}>
            Save
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

export function openDedicatedChatPage(
  cluster: string,
  namespace: string,
  name: string,
  sessionId?: string
) {
  writeLastChatAgent(cluster, namespace, name);
  if (sessionId) writeChatSession(cluster, namespace, name, sessionId);
  return chatPageHref(cluster, namespace, name, sessionId);
}
