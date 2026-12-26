import { useState, type ReactNode } from 'react';
import type { ApiError } from '@/api/client';
import { useGetConversation } from '@/api/generated/endpoints/ai/ai';
import type { ConversationDetailResponse } from '@/api/generated/model';
import type { SessionUser } from '@/features/auth/session';
import { randomUuid } from '@/lib/uuid';
import { ChatConversation } from './chat-conversation';
import { ChatError } from './chat-error-notice';
import { ChatHeader, NewChatButton } from './chat-header';
import type { ChatUiMessage, ChatUiPart } from './chat.types';
import { loadConversationId, saveConversationId } from './current-conversation';

type ChatSessionProps = { user: SessionUser; controls: ReactNode };

type Conversation = { id: string; saved: boolean };

/** Picks the conversation to show: the one this tab had open, or a new one. */
export function ChatSession({ user, controls }: ChatSessionProps) {
  const [{ id, saved }, setConversation] = useState(() => openConversation(user.id));
  const { data, error, isPending, refetch } = useGetConversation<
    ConversationDetailResponse,
    ApiError
  >(id, {
    query: { enabled: saved, gcTime: 0, staleTime: Infinity, refetchOnWindowFocus: false },
  });

  function startNew() {
    setConversation(newConversation());
  }

  const deleted = error?.status === 404;
  if (saved && !deleted && (isPending || error)) {
    return (
      <>
        <ChatHeader>
          <NewChatButton onClick={startNew} />
          {controls}
        </ChatHeader>
        <div className="flex-1 px-4 py-5">
          {error ? (
            <ChatError error={error} onRetry={() => void refetch()} />
          ) : (
            <p role="status" className="shimmer text-sm">
              Opening your conversation
            </p>
          )}
        </div>
      </>
    );
  }

  return (
    <ChatConversation
      key={id}
      id={id}
      user={user}
      savedMessages={toChatMessages(data)}
      controls={controls}
      onAsk={() => saveConversationId(user.id, id)}
      onNewChat={startNew}
    />
  );
}

function openConversation(userId: string): Conversation {
  const id = loadConversationId(userId);
  return id ? { id, saved: true } : newConversation();
}

/** The server stores the parts exactly as the AI SDK built them. */
function toChatMessages(response: ConversationDetailResponse | undefined): ChatUiMessage[] {
  const messages = response?.data.messages ?? [];
  return messages.map(({ id, role, parts }) => ({ id, role, parts: parts as ChatUiPart[] }));
}

function newConversation(): Conversation {
  return { id: randomUuid(), saved: false };
}
