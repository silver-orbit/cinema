import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ApiError } from '@/api/client';
import { getListConversationsQueryKey, useGetConversation } from '@/api/generated/endpoints/ai/ai';
import type { ConversationDetailResponse } from '@/api/generated/model';
import type { SessionUser } from '@/features/auth/session';
import { randomUuid } from '@/lib/uuid';
import { ChatConversation } from './chat-conversation';
import { ChatError } from './chat-error-notice';
import { ChatHeader, HistoryButton, NewChatButton } from './chat-header';
import { ChatHistory } from './chat-history';
import type { ChatUiMessage, ChatUiPart } from './chat.types';
import {
  forgetConversations,
  loadConversationId,
  saveConversationId,
} from './current-conversation';

type ChatSessionProps = { user: SessionUser; controls: ReactNode };

type Conversation = { id: string; saved: boolean };

/** Picks the conversation to show: the one this tab had open, or a new one. */
export function ChatSession({ user, controls }: ChatSessionProps) {
  const { t } = useTranslation('public');
  const queryClient = useQueryClient();
  const [{ id, saved }, setConversation] = useState(() => openConversation(user.id));
  const [historyOpen, setHistoryOpen] = useState(false);
  const chatRef = useRef<HTMLDivElement>(null);

  const { data, error, isPending, refetch } = useGetConversation<
    ConversationDetailResponse,
    ApiError
  >(id, {
    query: { enabled: saved, gcTime: 0, staleTime: Infinity, refetchOnWindowFocus: false },
  });

  // After the render, since a hidden input cannot take focus.
  useEffect(() => {
    if (!historyOpen) chatRef.current?.querySelector('textarea')?.focus();
  }, [historyOpen]);

  function startNew() {
    setHistoryOpen(false);
    setConversation(newConversation());
  }

  function selectConversation(nextId: string) {
    // It is still open behind the list, with messages newer than the saved copy.
    if (nextId === id) return setHistoryOpen(false);
    saveConversationId(user.id, nextId);
    setHistoryOpen(false);
    setConversation({ id: nextId, saved: true });
  }

  function handleDeleted(deletedId: string) {
    if (deletedId === id) {
      forgetConversations();
      setConversation(newConversation());
    }
  }

  function refreshHistory() {
    void queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() });
  }

  const deleted = error?.status === 404;
  const opening = saved && !deleted && (isPending || error);

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={chatRef}
        // Hidden, not removed: the newest messages, the draft and the scroll position live in it.
        style={{ visibility: historyOpen ? 'hidden' : undefined }}
        className="flex h-full flex-col"
      >
        {opening ? (
          <>
            <ChatHeader>
              <HistoryButton onClick={() => setHistoryOpen(true)} />
              <NewChatButton onClick={startNew} />
              {controls}
            </ChatHeader>
            <div className="flex-1 px-4 py-5">
              {error ? (
                <ChatError error={error} onRetry={() => void refetch()} />
              ) : (
                <p role="status" className="shimmer text-sm">
                  {t('Opening your conversation')}
                </p>
              )}
            </div>
          </>
        ) : (
          <ChatConversation
            key={id}
            id={id}
            user={user}
            savedMessages={toChatMessages(data)}
            controls={controls}
            onOpenHistory={() => setHistoryOpen(true)}
            onAsk={() => {
              saveConversationId(user.id, id);
              refreshHistory();
            }}
            onAnswerFinish={refreshHistory}
            onNewChat={startNew}
          />
        )}
      </div>
      {historyOpen && (
        <div className="absolute inset-0 flex flex-col">
          <ChatHeader subtitle={t('Past conversations')}>
            <HistoryButton active autoFocus onClick={() => setHistoryOpen(false)} />
            <NewChatButton onClick={startNew} />
            {controls}
          </ChatHeader>
          <ChatHistory
            userId={user.id}
            activeId={id}
            onSelect={selectConversation}
            onNewChat={startNew}
            onDeleted={handleDeleted}
          />
        </div>
      )}
    </div>
  );
}

function openConversation(userId: string): Conversation {
  const id = loadConversationId(userId);
  return id ? { id, saved: true } : newConversation();
}

/** The server stores the parts exactly as the AI SDK built them, plus message status. */
function toChatMessages(response: ConversationDetailResponse | undefined): ChatUiMessage[] {
  const messages = response?.data.messages ?? [];
  return messages.map(({ id, role, parts, status }) => ({
    id,
    role,
    parts: parts as ChatUiPart[],
    metadata: { status },
  }));
}

function newConversation(): Conversation {
  return { id: randomUuid(), saved: false };
}
