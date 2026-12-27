import type { TFunction } from 'i18next';
import { ChevronRight } from 'lucide-react';
import type { ChatToolName } from '@repo/contracts';
import { useTranslation } from 'react-i18next';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';
import type { ChatToolPart } from './chat.types';

const STEP_LABELS: Record<ChatToolName, { running: string; done: string }> = {
  findMovies: {
    running: tKey('Browsing movies', 'public'),
    done: tKey('Browsed movies', 'public'),
  },
  findCinemas: {
    running: tKey('Finding cinemas', 'public'),
    done: tKey('Found cinemas', 'public'),
  },
  findShowtimes: {
    running: tKey('Checking showtimes', 'public'),
    done: tKey('Checked showtimes', 'public'),
  },
  getPrices: { running: tKey('Checking prices', 'public'), done: tKey('Checked prices', 'public') },
};

type ChatStepsProps = { parts: ChatToolPart[]; working: boolean };

/** Shows the work live, then folds it into one line once the answer starts. */
export function ChatSteps({ parts, working }: ChatStepsProps) {
  const { t } = useTranslation('public');
  if (parts.length === 0) return null;
  const steps = parts.map((part) => (
    <ChatStep key={part.toolCallId} part={part} working={working} />
  ));
  if (working) {
    return (
      <>
        <ul className="space-y-1.5">{steps}</ul>
        {parts.every(isDone) && <ChatThinking />}
      </>
    );
  }

  return (
    <details className="group text-xs">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-faint-foreground hover:text-body-foreground [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" />
        {t('Looked up {{count}} thing', { count: parts.length })}
      </summary>
      <ul className="mt-2 ml-1.5 space-y-1.5 border-l border-white/10 pl-3">{steps}</ul>
    </details>
  );
}

export function ChatThinking() {
  const { t } = useTranslation('public');
  return (
    <p role="status" className="shimmer text-sm">
      {t('Thinking')}
    </p>
  );
}

function isDone({ state }: ChatToolPart): boolean {
  return state === 'output-available' || state === 'output-error';
}

/** A stopped answer keeps unfinished steps, which must not look busy forever. */
function ChatStep({ part, working }: { part: ChatToolPart; working: boolean }) {
  const { t } = useTranslation('public');
  const label = STEP_LABELS[part.type.slice('tool-'.length) as ChatToolName];
  const running = working && !isDone(part);
  const detail = describeInput(part.input);

  return (
    <li className="flex items-baseline gap-2 text-xs/5">
      <span
        aria-hidden="true"
        className={cn(
          'size-1.5 shrink-0 -translate-y-px rounded-full',
          dotColor(part.state, running),
        )}
      />
      <span className={running ? 'shimmer' : 'text-body-foreground'}>
        {t(running ? label.running : label.done)}
      </span>
      {detail && <span className="min-w-0 truncate text-faint-foreground">{detail}</span>}
      <span className="ml-auto shrink-0 text-faint-foreground">{resultOf(t, part)}</span>
    </li>
  );
}

function dotColor(state: ChatToolPart['state'], running: boolean): string {
  if (running) return 'animate-pulse bg-primary';
  if (state === 'output-available') return 'bg-success';
  return state === 'output-error' ? 'bg-error' : 'bg-faint-foreground';
}

function resultOf(t: TFunction<'public'>, part: ChatToolPart): string {
  if (part.state === 'output-available')
    return t('{{total}} found', { total: part.output.items.length });
  return part.state === 'output-error' ? t('failed') : '';
}

/** `{ place: 'Sài Gòn', timeFrom: '18:00' }` becomes `Sài Gòn, 18:00`. */
function describeInput(input: Record<string, unknown> | undefined): string {
  const words = Object.values(input ?? {}).filter((value) => typeof value === 'string');
  return [...new Set(words)].join(', ');
}
