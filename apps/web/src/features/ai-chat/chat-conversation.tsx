import { useChat } from '@ai-sdk/react';
import { suggestionsIn } from '@repo/contracts';
import { ArrowDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { SessionUser } from '@/features/auth/session';
import { cn } from '@/lib/cn';
import { ChatAnswer } from './chat-answer';
import { ChatComposer } from './chat-composer';
import { ChatError, ChatNotice } from './chat-error-notice';
import { ChatHeader, ChatStatusLine, HistoryButton, NewChatButton } from './chat-header';
import { notAskedYet, textOf } from './chat-message';
import { ChatThinking } from './chat-steps';
import { chatTransport } from './chat-transport';
import { ChatWelcome } from './chat-welcome';
import type { ChatUiMessage } from './chat.types';
import { useChatStatus } from './use-chat-status';
import { useStickToBottom } from './use-stick-to-bottom';

type ChatConversationProps = {
  id: string;
  user: SessionUser;
  savedMessages: ChatUiMessage[];
  controls: ReactNode;
  onOpenHistory: () => void;
  onAsk: () => void;
  onAnswerFinish?: () => void;
  onNewChat: () => void;
};

export function ChatConversation({
  id,
  user,
  savedMessages,
  controls,
  onOpenHistory,
  onAsk,
  onAnswerFinish,
  onNewChat,
}: ChatConversationProps) {
  const { t } = useTranslation(['public', 'common']);
  const [savedIds] = useState(() => new Set(savedMessages.map((message) => message.id)));
  const service = useChatStatus();
  const { messages, sendMessage, status, stop, error, regenerate } = useChat<ChatUiMessage>({
    id,
    messages: savedMessages,
    transport: chatTransport,
    onFinish: () => onAnswerFinish?.(),
  });
  const { ref, atBottom, onScroll, scrollToBottom } = useStickToBottom(messages, status);

  const busy = status === 'submitted' || status === 'streaming';
  const lastMessage = messages.at(-1);
  const unanswered = !busy && !error && lastMessage !== undefined && !isAnswered(lastMessage);

  function ask(text: string) {
    onAsk();
    scrollToBottom();
    void sendMessage({ text });
  }

  function askAgain() {
    void regenerate();
  }

  return (
    <>
      <ChatHeader busy={busy} subtitle={<ChatStatusLine {...service} />}>
        <HistoryButton disabled={busy} onClick={onOpenHistory} />
        <NewChatButton disabled={busy || messages.length === 0} onClick={onNewChat} />
        {controls}
      </ChatHeader>

      <div
        ref={ref}
        onScroll={onScroll}
        className="slim-scrollbar flex-1 overflow-y-auto overscroll-contain"
      >
        <div
          role="log"
          aria-label={t('Conversation')}
          aria-busy={busy}
          className="mx-auto min-h-full w-full max-w-3xl space-y-6 px-4 py-5"
        >
          {messages.length === 0 && <ChatWelcome name={firstName(user)} onPick={ask} />}
          {messages.map((message) => {
            const isNew = !savedIds.has(message.id);
            const isLast = message === lastMessage;
            return message.role === 'user' ? (
              <ChatQuestion key={message.id} isNew={isNew}>
                {textOf(message)}
              </ChatQuestion>
            ) : (
              <ChatAnswer
                key={message.id}
                message={message}
                isNew={isNew}
                streaming={busy && isLast}
                latest={isLast && !error}
                suggestions={isLast ? notAskedYet(suggestionsIn(textOf(message)), messages) : []}
                onAsk={ask}
                onAskAgain={askAgain}
              />
            );
          })}
          {status === 'submitted' && <ChatThinking />}
          {error && <ChatError error={error} onRetry={askAgain} />}
          {unanswered && (
            <ChatNotice text={t('This question has no answer yet.')} onRetry={askAgain} />
          )}
        </div>
      </div>

      <div className="relative">
        {!atBottom && <JumpToLatest onClick={scrollToBottom} />}
        <ChatComposer busy={busy} onSend={ask} onStop={() => void stop()} />
      </div>
    </>
  );
}

/** False when the customer stopped, or the model failed, before the first word. */
function isAnswered(message: ChatUiMessage): boolean {
  return message.role === 'assistant' && textOf(message) !== '';
}

function firstName({ fullName }: SessionUser): string {
  return fullName.trim().split(/\s+/).at(-1) ?? '';
}

function ChatQuestion({ isNew, children }: { isNew: boolean; children: string }) {
  return (
    <div
      className={cn(
        'ml-auto w-fit max-w-[85%] origin-bottom-right rounded-3xl rounded-br-lg bg-surface-2 px-4 py-2.5 text-sm/6 break-words whitespace-pre-wrap',
        isNew && 'rise',
      )}
    >
      {children}
    </div>
  );
}

function JumpToLatest({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation('public');

  return (
    <button
      type="button"
      aria-label={t('Jump to latest')}
      onClick={onClick}
      className="absolute -top-10 left-1/2 grid size-9 -translate-x-1/2 place-items-center rounded-full border border-white/10 bg-surface shadow-lg hover:bg-surface-2"
    >
      <ArrowDown className="size-4" />
    </button>
  );
}
