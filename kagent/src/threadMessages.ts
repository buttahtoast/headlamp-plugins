import type { ThreadMessageLike } from '@assistant-ui/react';
import { ConversationTurn, TaskStatusLabel, ToolCallView } from './chat';

function asArgs(payload: unknown): Record<string, string | number | boolean | null> {
  const encoded = JSON.parse(JSON.stringify(payload ?? {})) as unknown;
  if (encoded && typeof encoded === 'object' && !Array.isArray(encoded)) {
    return encoded as Record<string, string | number | boolean | null>;
  }
  return { value: encoded === null || encoded === undefined ? null : String(encoded) };
}

function assistantStatus(turn: ConversationTurn): NonNullable<ThreadMessageLike['status']> {
  if (turn.streaming) return { type: 'running' };
  if (turn.status === 'Canceled') return { type: 'incomplete', reason: 'cancelled' };
  if (turn.status === 'Failed' || turn.error) {
    return { type: 'incomplete', reason: 'error', error: turn.error };
  }
  return { type: 'complete', reason: 'stop' };
}

function toolPart(tool: ToolCallView) {
  const completed = tool.status === 'completed' || Boolean(asArgs(tool.payload).response);
  return {
    type: 'tool-call' as const,
    toolCallId: tool.id,
    toolName: tool.name,
    args: asArgs(tool.payload),
    argsText: JSON.stringify(tool.payload ?? {}, null, 2),
    result: completed ? tool.payload : undefined,
  };
}

export function conversationToThreadMessages(
  conversation: ConversationTurn[]
): ThreadMessageLike[] {
  return conversation.flatMap(turn => {
    const user: ThreadMessageLike = {
      id: `${turn.id}-user`,
      role: 'user',
      content: [{ type: 'text', text: turn.userText }],
    };
    const content: ThreadMessageLike['content'] = [
      ...turn.tools.map(toolPart),
      ...(turn.agentText ? [{ type: 'text' as const, text: turn.agentText }] : []),
    ] as ThreadMessageLike['content'];
    const assistant: ThreadMessageLike = {
      id: `${turn.id}-assistant`,
      role: 'assistant',
      content,
      status: assistantStatus(turn),
      metadata: {
        custom: {
          taskStatus: turn.status,
          error: turn.error,
        },
      },
    };
    return [user, assistant];
  });
}

export function taskStatusFromMessage(message: {
  metadata?: { custom?: Record<string, unknown> };
}): TaskStatusLabel | undefined {
  const value = message.metadata?.custom?.taskStatus;
  return typeof value === 'string' ? (value as TaskStatusLabel) : undefined;
}
