import { CHAT_MAX_QUESTION_LENGTH } from '@repo/contracts';
import { ArrowUp, Square } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';

const roundButton =
  'grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition hover:bg-primary-strong disabled:bg-white/10 disabled:text-faint-foreground';

type ChatComposerProps = {
  busy: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
};

export function ChatComposer({ busy, onSend, onStop }: ChatComposerProps) {
  const { t } = useTranslation(['public', 'common']);
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const question = text.trim();

  useEffect(() => inputRef.current?.focus(), []);

  function send(event: FormEvent | KeyboardEvent) {
    event.preventDefault();
    if (busy || !question) return;
    onSend(question);
    setText('');
  }

  function handleKeyDown(event: KeyboardEvent) {
    // Vietnamese input methods confirm a word with Enter while composing.
    const confirmsWord = event.nativeEvent.isComposing;
    if (event.key === 'Enter' && !event.shiftKey && !confirmsWord) send(event);
  }

  return (
    <form onSubmit={send} className="mx-auto w-full max-w-3xl px-3 pt-1 pb-3">
      <div className="flex items-end gap-2 rounded-3xl border border-white/10 bg-surface p-1.5 pl-4 transition-colors focus-within:border-primary/50">
        <textarea
          ref={inputRef}
          rows={1}
          aria-label={t('Your question')}
          placeholder={t('Ask about movies or showtimes')}
          maxLength={CHAT_MAX_QUESTION_LENGTH}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleKeyDown}
          className="field-sizing-content max-h-32 flex-1 resize-none self-center bg-transparent py-1.5 text-sm/6 outline-none placeholder:text-faint-foreground"
        />
        {busy ? (
          <button type="button" aria-label={t('Stop')} onClick={onStop} className={roundButton}>
            <Square className="size-3.5 fill-current" />
          </button>
        ) : (
          <button aria-label={t('Send')} disabled={!question} className={roundButton}>
            <ArrowUp className="size-4.5" />
          </button>
        )}
      </div>
      <p className="mt-2 text-center text-[11px] text-faint-foreground">
        {t('The assistant can make mistakes.')}
      </p>
    </form>
  );
}
