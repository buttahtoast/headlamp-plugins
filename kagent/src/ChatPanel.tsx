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
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AgentCard, fetchAgentCard, streamChat } from './a2a';
import {
  applyChatEvents,
  conversationContextId,
  ConversationTurn,
  finishConversationTurn,
  startConversationTurn,
  statusColor,
  ToolCallView,
  toolStatusLabel,
} from './chat';
import { SafeMarkdown } from './markdown';
import { chatAccess, chatDeniedMessage, errorMessage, Manifest } from './model';
import { currentRuntimeMode } from './settings';
import { RuntimeClient } from './transport';

function sessionKey(item: Manifest) {
  return `kagent-session:${item.metadata.namespace}/${item.metadata.name}`;
}

function ToolRow({ tool }: { tool: ToolCallView }) {
  const [open, setOpen] = useState(false);
  const status = toolStatusLabel(tool.status);
  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, px: 1, py: 0.5 }}>
      <Stack direction="row" spacing={1} alignItems="center">
        <Typography variant="body2" sx={{ fontFamily: 'monospace', flex: 1 }}>
          {tool.name}
        </Typography>
        <Chip
          size="small"
          variant="outlined"
          color={status === 'Completed' ? 'success' : status === 'Failed' ? 'error' : 'default'}
          label={status}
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
          {JSON.stringify(tool.payload, null, 2)}
        </Box>
      </Collapse>
    </Box>
  );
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
  const [card, setCard] = useState<AgentCard>();
  const [cardError, setCardError] = useState('');
  const [cardLoading, setCardLoading] = useState(true);
  const [input, setInput] = useState('');
  const [conversation, setConversation] = useState<ConversationTurn[]>([]);
  const [busy, setBusy] = useState(false);
  const [contextId, setContextId] = useState<string | undefined>(
    () => sessionStorage.getItem(sessionKey(item)) || undefined
  );
  const abortRef = useRef<AbortController>();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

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
    const node = scrollerRef.current;
    if (node && stickToBottom.current) node.scrollTop = node.scrollHeight;
  }, [conversation, busy]);

  const canSend = access === 'chat' && !busy && Boolean(input.trim());

  function rememberContext(next?: string) {
    if (!next) return;
    setContextId(next);
    sessionStorage.setItem(sessionKey(item), next);
  }

  async function send() {
    if (!canSend) return;
    const controller = new AbortController();
    abortRef.current = controller;
    const text = input.trim();
    setInput('');
    setBusy(true);
    stickToBottom.current = true;
    setConversation(current => [...current, startConversationTurn(text)]);
    try {
      await streamChat({
        client,
        namespace: item.metadata.namespace!,
        name: item.metadata.name,
        text,
        token: client.token,
        contextId,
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

  const empty = conversation.length === 0;
  const gated = access !== 'chat';
  const composerHint = useMemo(() => {
    if (gated) return 'Chat is unavailable for this account.';
    if (busy) return 'Streaming response…';
    return 'Enter to send, Shift+Enter for a newline';
  }, [gated, busy]);

  return (
    <Stack spacing={1.5} sx={{ minHeight: 520 }}>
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
      <Box
        ref={scrollerRef}
        onScroll={event => {
          const node = event.currentTarget;
          stickToBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
        }}
        sx={{
          flex: 1,
          minHeight: 320,
          maxHeight: 'calc(100vh - 340px)',
          overflow: 'auto',
          border: 1,
          borderColor: 'divider',
          borderRadius: 1,
          p: 1.5,
          bgcolor: 'background.default',
        }}
      >
        {empty && (
          <Typography variant="body2" color="text.secondary">
            {gated
              ? 'You can inspect this agent card. Sending messages requires chat permission.'
              : 'Send a message to start a conversation with this agent.'}
          </Typography>
        )}
        <Stack spacing={2}>
          {conversation.map(turn => (
            <Stack key={turn.id} spacing={1}>
              <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Box
                  sx={{
                    maxWidth: 640,
                    px: 1.5,
                    py: 1,
                    borderRadius: 1,
                    bgcolor: 'action.selected',
                  }}
                >
                  <Typography variant="caption" color="text.secondary">
                    You
                  </Typography>
                  <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                    {turn.userText}
                  </Typography>
                </Box>
              </Box>
              <Box
                sx={{
                  maxWidth: 760,
                  px: 1.5,
                  py: 1,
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
                  {turn.status && (
                    <Chip size="small" color={statusColor(turn.status)} label={turn.status} />
                  )}
                  {turn.streaming && <CircularProgress size={12} />}
                </Stack>
                {turn.tools.map(tool => (
                  <Box key={tool.id} sx={{ mb: 1 }}>
                    <ToolRow tool={tool} />
                  </Box>
                ))}
                {turn.agentText ? (
                  <SafeMarkdown text={turn.agentText} />
                ) : turn.streaming ? (
                  <Typography variant="body2" color="text.secondary">
                    Waiting for the agent response…
                  </Typography>
                ) : null}
                {turn.error && (
                  <Alert severity="error" sx={{ mt: 1 }}>
                    {turn.error}
                  </Alert>
                )}
              </Box>
            </Stack>
          ))}
        </Stack>
      </Box>
      <Stack spacing={0.5}>
        <Stack direction="row" spacing={1} alignItems="flex-end">
          <TextField
            value={input}
            onChange={event => setInput(event.target.value)}
            placeholder="Message the agent"
            variant="outlined"
            fullWidth
            multiline
            minRows={2}
            maxRows={6}
            disabled={gated || busy}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void send();
              }
            }}
          />
          {busy ? (
            <Button variant="outlined" onClick={() => abortRef.current?.abort()}>
              Stop
            </Button>
          ) : (
            <Button variant="contained" onClick={() => void send()} disabled={!canSend}>
              Send
            </Button>
          )}
        </Stack>
        <Typography variant="caption" color="text.secondary">
          {composerHint}
        </Typography>
      </Stack>
    </Stack>
  );
}
