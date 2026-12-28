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
  IconButton,
  Stack,
  Typography,
} from '@mui/material';
import { useEffect, useMemo, useRef, useState } from 'react';
import remarkGfm from 'remark-gfm';
import { AgentCard, fetchAgentCard, streamChat } from './a2a';
import {
  applyChatEvents,
  chatSessionKey,
  conversationContextId,
  ConversationTurn,
  finishConversationTurn,
  startConversationTurn,
  statusColor,
  statusIsProminent,
  toolStatusLabel,
} from './chat';
import { highlightCode } from './codeHighlight';
import { chatAccess, chatDeniedMessage, errorMessage, Manifest } from './model';
import { currentRuntimeMode } from './settings';
import { conversationToThreadMessages, taskStatusFromMessage } from './threadMessages';
import { RuntimeClient } from './transport';

const THREAD_MAX_WIDTH = 720;

function sessionKey(cluster: string, item: Manifest) {
  return chatSessionKey(cluster, item.metadata.namespace!, item.metadata.name);
}

function appendText(message: AppendMessage) {
  return message.content
    .filter((part): part is { type: 'text'; text: string } => part.type === 'text')
    .map(part => part.text)
    .join('')
    .trim();
}

function shortSessionId(contextId: string) {
  return contextId.length > 12 ? `${contextId.slice(0, 8)}…` : contextId;
}

function AgentCardHeader({
  card,
  fallbackName,
  loading,
  contextId,
  onNewSession,
}: {
  card?: AgentCard;
  fallbackName: string;
  loading: boolean;
  contextId?: string;
  onNewSession: () => void;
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
      {contextId && (
        <Stack
          direction="row"
          spacing={1}
          alignItems="center"
          sx={{ px: 2, py: 0.5, borderTop: 1, borderColor: 'divider' }}
        >
          <Typography variant="caption" color="text.secondary">
            Session {shortSessionId(contextId)}
          </Typography>
          <Box sx={{ flex: 1 }} />
          <Button size="small" onClick={onNewSession}>
            Start new session
          </Button>
        </Stack>
      )}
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
                paddingTop: 12,
                paddingBottom: 12,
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
}: {
  item: Manifest;
  permissions: Record<string, boolean>;
  client: RuntimeClient;
}) {
  const mode = currentRuntimeMode();
  const access = chatAccess({ ...permissions, mode });
  const gated = access !== 'chat';
  const [card, setCard] = useState<AgentCard>();
  const [cardError, setCardError] = useState('');
  const [cardLoading, setCardLoading] = useState(true);
  const [conversation, setConversation] = useState<ConversationTurn[]>([]);
  const [busy, setBusy] = useState(false);
  const [contextId, setContextId] = useState<string | undefined>(
    () => sessionStorage.getItem(sessionKey(client.cluster, item)) || undefined
  );
  const abortRef = useRef<AbortController>();
  const contextRef = useRef(contextId);
  contextRef.current = contextId;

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

  function rememberContext(next?: string) {
    if (!next) return;
    setContextId(next);
    sessionStorage.setItem(sessionKey(client.cluster, item), next);
  }

  function startNewSession() {
    sessionStorage.removeItem(sessionKey(client.cluster, item));
    setContextId(undefined);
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

  const messages = useMemo(() => conversationToThreadMessages(conversation), [conversation]);
  const runtime = useExternalStoreRuntime({
    isRunning: busy,
    isDisabled: gated,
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
      spacing={1.25}
      className="kagent-chat"
      sx={{ height: 'calc(100vh - 220px)', minHeight: 560 }}
    >
      {gated && (
        <Alert severity="warning">
          {chatDeniedMessage(item.metadata.namespace, mode)}
          {permissions.get ? ' and its agent card' : ''}.
        </Alert>
      )}
      {cardError && <Alert severity="warning">{cardError}</Alert>}
      <AgentCardHeader
        card={card}
        fallbackName={item.metadata.name}
        loading={cardLoading}
        contextId={contextId}
        onNewSession={startNewSession}
      />
      <Box sx={{ flex: 1, minHeight: 0 }}>
        <AssistantRuntimeProvider runtime={runtime}>
          <AgentThread gated={gated} skills={card?.skills || []} />
        </AssistantRuntimeProvider>
      </Box>
    </Stack>
  );
}
