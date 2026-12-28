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
import { MarkdownTextPrimitive } from '@assistant-ui/react-markdown';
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
  Stack,
  Typography,
} from '@mui/material';
import { useEffect, useMemo, useRef, useState } from 'react';
import remarkGfm from 'remark-gfm';
import { AgentCard, fetchAgentCard, streamChat } from './a2a';
import {
  applyChatEvents,
  conversationContextId,
  ConversationTurn,
  finishConversationTurn,
  startConversationTurn,
  statusColor,
  toolStatusLabel,
} from './chat';
import { chatAccess, chatDeniedMessage, errorMessage, Manifest } from './model';
import { currentRuntimeMode } from './settings';
import { conversationToThreadMessages, taskStatusFromMessage } from './threadMessages';
import { RuntimeClient } from './transport';

function sessionKey(item: Manifest) {
  return `kagent-session:${item.metadata.namespace}/${item.metadata.name}`;
}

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
}: {
  card?: AgentCard;
  fallbackName: string;
  loading: boolean;
}) {
  if (loading && !card) {
    return (
      <Stack direction="row" spacing={1} alignItems="center" sx={{ py: 1 }}>
        <CircularProgress size={16} />
        <Typography variant="body2" color="text.secondary">
          Loading agent card…
        </Typography>
      </Stack>
    );
  }
  if (!card) return null;
  return (
    <Accordion disableGutters elevation={0} sx={{ border: 1, borderColor: 'divider' }}>
      <AccordionSummary expandIcon={<Typography variant="caption">Details</Typography>}>
        <Stack spacing={0.75} sx={{ width: '100%', pr: 1 }}>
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
  );
}

function CodeHeader({ language }: { language?: string }) {
  if (!language) return null;
  return (
    <Typography
      variant="caption"
      color="text.secondary"
      sx={{ display: 'block', px: 1.5, pt: 0.75 }}
    >
      {language}
    </Typography>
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
        '& p': { m: 0, mb: 0.75, fontSize: '0.875rem' },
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
          my: 1,
          p: 1.5,
          overflow: 'auto',
          bgcolor: 'action.hover',
          border: 1,
          borderColor: 'divider',
          borderRadius: 1,
        },
        '& pre code': { bgcolor: 'transparent', p: 0 },
        '& .aui-code-header-root': {
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          px: 1.5,
          pt: 0.75,
          color: 'text.secondary',
          fontSize: 12,
        },
      }}
    >
      <MarkdownTextPrimitive
        remarkPlugins={[remarkGfm]}
        smooth={false}
        components={{ CodeHeader }}
      />
    </Box>
  );
}

function ToolCallCard({ toolName, args, result, status }: ToolCallMessagePartProps) {
  const [open, setOpen] = useState(false);
  const running = status?.type === 'running' || result === undefined;
  const label = toolStatusLabel(running ? 'running' : 'completed');
  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, px: 1, py: 0.5, mb: 1 }}>
      <Stack direction="row" spacing={1} alignItems="center">
        <Typography variant="body2" sx={{ fontFamily: 'monospace', flex: 1 }}>
          {toolName}
        </Typography>
        <Chip
          size="small"
          variant="outlined"
          color={label === 'Completed' ? 'success' : 'default'}
          label={label}
        />
        <Button size="small" onClick={() => setOpen(value => !value)}>
          {open ? 'Hide' : 'Details'}
        </Button>
      </Stack>
      <Collapse in={open}>
        <Box
          component="pre"
          sx={{
            m: 0,
            mt: 1,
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
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1.5 }}>
        <Box sx={{ maxWidth: 640, px: 1.5, py: 1, borderRadius: 1, bgcolor: 'action.selected' }}>
          <Typography variant="caption" color="text.secondary">
            You
          </Typography>
          <MessagePrimitive.Parts />
        </Box>
      </Box>
    </MessagePrimitive.Root>
  );
}

function AssistantMessage() {
  const status = useAuiState(state => taskStatusFromMessage(state.message));
  const error = useAuiState(state => state.message.metadata?.custom?.error);
  return (
    <MessagePrimitive.Root>
      <Box
        sx={{
          maxWidth: 760,
          px: 1.5,
          py: 1,
          mb: 1.5,
          borderRadius: 1,
          border: 1,
          borderColor: 'divider',
          bgcolor: 'background.paper',
        }}
      >
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.75 }}>
          <Typography variant="caption" color="text.secondary">
            Agent
          </Typography>
          {status && <Chip size="small" color={statusColor(status)} label={status} />}
          <AuiIf condition={state => state.message.status?.type === 'running'}>
            <CircularProgress size={12} />
          </AuiIf>
        </Stack>
        <MessagePrimitive.Parts
          components={{
            Text: MarkdownText,
            tools: { Fallback: ToolCallCard },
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

function AgentThread({ gated }: { gated: boolean }) {
  return (
    <ThreadPrimitive.Root>
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          minHeight: 320,
          maxHeight: 'calc(100vh - 340px)',
          border: 1,
          borderColor: 'divider',
          borderRadius: 1,
          bgcolor: 'background.default',
        }}
      >
        <ThreadPrimitive.Viewport
          style={{ flex: 1, overflowY: 'auto', padding: 12, minHeight: 240 }}
        >
          <AuiIf condition={state => state.thread.isEmpty}>
            <Typography variant="body2" color="text.secondary">
              {gated
                ? 'You can inspect this agent card. Sending messages requires chat permission.'
                : 'Send a message to start a conversation with this agent.'}
            </Typography>
          </AuiIf>
          <ThreadPrimitive.Messages>
            {({ message }) => (message.role === 'user' ? <UserMessage /> : <AssistantMessage />)}
          </ThreadPrimitive.Messages>
        </ThreadPrimitive.Viewport>
        <Box sx={{ p: 1.5, borderTop: 1, borderColor: 'divider' }}>
          <ComposerPrimitive.Root>
            <Stack spacing={0.5}>
              <Stack direction="row" spacing={1} alignItems="flex-end">
                <Box
                  sx={{
                    flex: 1,
                    '& textarea': {
                      width: '100%',
                      minHeight: 56,
                      maxHeight: 144,
                      resize: 'none',
                      boxSizing: 'border-box',
                      px: 1.5,
                      py: 1,
                      border: 1,
                      borderColor: 'divider',
                      borderRadius: 1,
                      bgcolor: 'background.paper',
                      color: 'text.primary',
                      font: 'inherit',
                    },
                  }}
                >
                  <ComposerPrimitive.Input
                    placeholder="Message the agent"
                    rows={2}
                    disabled={gated}
                  />
                </Box>
                <AuiIf condition={state => state.thread.isRunning}>
                  <ComposerPrimitive.Cancel asChild>
                    <Button variant="outlined">Stop</Button>
                  </ComposerPrimitive.Cancel>
                </AuiIf>
                <AuiIf condition={state => !state.thread.isRunning}>
                  <ComposerPrimitive.Send asChild>
                    <Button variant="contained">Send</Button>
                  </ComposerPrimitive.Send>
                </AuiIf>
              </Stack>
              <Typography variant="caption" color="text.secondary">
                {gated
                  ? 'Chat is unavailable for this account.'
                  : 'Enter to send, Shift+Enter for a newline'}
              </Typography>
            </Stack>
          </ComposerPrimitive.Root>
        </Box>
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
    () => sessionStorage.getItem(sessionKey(item)) || undefined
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
    sessionStorage.setItem(sessionKey(item), next);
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
    <Stack spacing={1.5} sx={{ minHeight: 520 }} className="kagent-chat">
      {gated && (
        <Alert severity="warning">
          {chatDeniedMessage(item.metadata.namespace, mode)}
          {permissions.get ? ' and its agent card' : ''}.
        </Alert>
      )}
      {cardError && <Alert severity="warning">{cardError}</Alert>}
      <AgentCardHeader card={card} fallbackName={item.metadata.name} loading={cardLoading} />
      {contextId && (
        <Alert
          severity="info"
          action={
            <Button
              size="small"
              onClick={() => {
                sessionStorage.removeItem(sessionKey(item));
                setContextId(undefined);
              }}
            >
              Start new session
            </Button>
          }
        >
          Resuming session {contextId}
        </Alert>
      )}
      <AssistantRuntimeProvider runtime={runtime}>
        <AgentThread gated={gated} />
      </AssistantRuntimeProvider>
    </Stack>
  );
}
