import { useTranslation } from 'react-i18next';

type ChatSuggestionsProps = { questions: string[]; onAsk: (text: string) => void };

export function ChatSuggestions({ questions, onAsk }: ChatSuggestionsProps) {
  const { t } = useTranslation('public');

  if (questions.length === 0) return null;
  return (
    <ul aria-label={t('Suggested questions')} className="flex flex-col items-end gap-1.5">
      {questions.map((question) => (
        <li key={question}>
          <button
            type="button"
            onClick={() => onAsk(question)}
            className="rounded-2xl border border-primary/35 bg-surface/60 px-3.5 py-1.5 text-right text-[13px]/5 text-soft-foreground transition-colors hover:border-primary hover:text-primary"
          >
            {question}
          </button>
        </li>
      ))}
    </ul>
  );
}
