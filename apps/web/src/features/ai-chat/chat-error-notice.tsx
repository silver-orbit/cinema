import { useTranslation } from 'react-i18next';
import { chatErrorMessage } from './chat-error';

type ChatErrorProps = { error: Error; onRetry: () => void };

export function ChatError({ error, onRetry }: ChatErrorProps) {
  return <ChatNotice text={chatErrorMessage(error)} onRetry={onRetry} />;
}

export function ChatNotice({ text, onRetry }: { text: string; onRetry: () => void }) {
  const { t } = useTranslation('public');
  return (
    <div
      role="alert"
      className="flex items-center justify-between gap-3 rounded-2xl border border-error/20 bg-error/5 px-4 py-3 text-sm"
    >
      <p>{text}</p>
      <button
        type="button"
        onClick={onRetry}
        className="shrink-0 font-semibold text-primary hover:underline"
      >
        {t('Try again')}
      </button>
    </div>
  );
}
