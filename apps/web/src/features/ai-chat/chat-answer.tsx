import { splitAnswer } from '@repo/contracts';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';
import { CardGroup } from './cards/card-group';
import { ActionButton, CopyButton } from './chat-actions';
import { contentOf, textOf, toolPartsOf, withNamedMovies } from './chat-message';
import { ChatSteps } from './chat-steps';
import { ChatSuggestions } from './chat-suggestions';
import type { ChatMessageStatus, ChatUiMessage } from './chat.types';

const UNFINISHED_NOTES: Record<ChatMessageStatus, string | null> = {
  completed: null,
  stopped: tKey('Answer was stopped before finishing.', 'public'),
  failed: tKey('Answer failed before finishing.', 'public'),
};

type ChatAnswerProps = {
  message: ChatUiMessage;
  isNew: boolean;
  streaming: boolean;
  /** Only the latest answer offers what to do next. */
  latest: boolean;
  suggestions: string[];
  onAsk: (text: string) => void;
  onAskAgain: () => void;
};

export function ChatAnswer({
  message,
  isNew,
  streaming,
  latest,
  suggestions,
  onAsk,
  onAskAgain,
}: ChatAnswerProps) {
  const { t } = useTranslation(['public', 'common']);
  const answer = textOf(message);
  const content = contentOf(message, splitAnswer(answer));
  const blocks = streaming ? content : withNamedMovies(message, content);
  const plainText = blocks.flatMap((block) => (block.type === 'text' ? block.text : [])).join('\n');
  // An empty latest answer already has a notice with "Try again" below it.
  const isUnfinished = !streaming && !(latest && !answer);
  const unfinishedNote = isUnfinished && UNFINISHED_NOTES[message.metadata?.status ?? 'completed'];

  return (
    <div className={cn('@container space-y-3', isNew && 'rise-items')}>
      <ChatSteps parts={toolPartsOf(message)} working={streaming && blocks.length === 0} />
      {blocks.map((block, index) =>
        block.type === 'text' ? (
          <AnswerText
            key={index}
            text={block.text}
            typing={streaming && index === blocks.length - 1}
          />
        ) : (
          <CardGroup key={index} cards={block.cards} />
        ),
      )}
      {unfinishedNote && (
        <p className="flex items-center gap-1.5 text-xs text-warning" role="status">
          <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{t(unfinishedNote)}</span>
        </p>
      )}
      {!streaming && answer && (
        <div className="flex items-start justify-between gap-3">
          <div className="flex gap-1">
            {plainText && <CopyButton text={plainText} />}
            {latest && (
              <ActionButton aria-label={t('Ask again')} onClick={onAskAgain}>
                <RefreshCw className="size-3.5" />
              </ActionButton>
            )}
          </div>
          {latest && <ChatSuggestions questions={suggestions} onAsk={onAsk} />}
        </div>
      )}
    </div>
  );
}

function AnswerText({ text, typing }: { text: string; typing: boolean }) {
  return (
    <p className="text-sm/6 break-words whitespace-pre-wrap text-soft-foreground">
      {text}
      {typing && (
        <span
          aria-hidden="true"
          className="ml-1 inline-block h-4 w-1.5 animate-pulse rounded-xs bg-primary align-text-bottom"
        />
      )}
    </p>
  );
}
