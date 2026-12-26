import { splitAnswer, suggestionsIn } from '@repo/contracts';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/cn';
import { CardGroup } from './cards/card-group';
import { ActionButton, CopyButton } from './chat-actions';
import { contentOf, textOf, toolPartsOf, withNamedMovies } from './chat-message';
import { ChatSteps } from './chat-steps';
import { ChatSuggestions } from './chat-suggestions';
import type { ChatUiMessage } from './chat.types';

type ChatAnswerProps = {
  message: ChatUiMessage;
  isNew: boolean;
  streaming: boolean;
  /** Only the latest answer offers what to do next. */
  latest: boolean;
  onAsk: (text: string) => void;
  onAskAgain: () => void;
};

export function ChatAnswer({
  message,
  isNew,
  streaming,
  latest,
  onAsk,
  onAskAgain,
}: ChatAnswerProps) {
  const answer = textOf(message);
  const content = contentOf(message, splitAnswer(answer));
  const blocks = streaming ? content : withNamedMovies(message, content);
  const plainText = blocks.flatMap((block) => (block.type === 'text' ? block.text : [])).join('\n');
  const savedStatus = message.metadata?.status;
  const incompleteLabel =
    !streaming && savedStatus === 'stopped'
      ? 'Answer was stopped before finishing.'
      : !streaming && savedStatus === 'failed'
        ? 'Answer failed before finishing.'
        : null;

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
      {incompleteLabel ? (
        <p className="flex items-center gap-1.5 text-xs text-warning" role="status">
          <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{incompleteLabel}</span>
        </p>
      ) : null}
      {!streaming && answer && (
        <div className="flex items-start justify-between gap-3">
          <div className="flex gap-1">
            {plainText && <CopyButton text={plainText} />}
            {latest && (
              <ActionButton aria-label="Ask again" onClick={onAskAgain}>
                <RefreshCw className="size-3.5" />
              </ActionButton>
            )}
          </div>
          {latest && <ChatSuggestions questions={suggestionsIn(answer)} onAsk={onAsk} />}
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
