import { ChevronRight } from 'lucide-react';
import type { ChatToolName } from '@repo/contracts';
import { cn } from '@/lib/cn';
import type { ChatToolPart } from './chat.types';

const STEP_LABELS: Record<ChatToolName, { running: string; done: string }> = {
  findMovies: { running: 'Browsing movies', done: 'Browsed movies' },
  findCinemas: { running: 'Finding cinemas', done: 'Found cinemas' },
  findShowtimes: { running: 'Checking showtimes', done: 'Checked showtimes' },
  getPrices: { running: 'Checking prices', done: 'Checked prices' },
};

type ChatStepsProps = { parts: ChatToolPart[]; working: boolean };

/** Shows the work live, then folds it into one line once the answer starts. */
export function ChatSteps({ parts, working }: ChatStepsProps) {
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
        Looked up {parts.length} {parts.length === 1 ? 'thing' : 'things'}
      </summary>
      <ul className="mt-2 ml-1.5 space-y-1.5 border-l border-white/10 pl-3">{steps}</ul>
    </details>
  );
}

export function ChatThinking() {
  return (
    <p role="status" className="shimmer text-sm">
      Thinking
    </p>
  );
}

function isDone({ state }: ChatToolPart): boolean {
  return state === 'output-available' || state === 'output-error';
}

/** A stopped answer keeps unfinished steps, which must not look busy forever. */
function ChatStep({ part, working }: { part: ChatToolPart; working: boolean }) {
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
        {running ? label.running : label.done}
      </span>
      {detail && <span className="min-w-0 truncate text-faint-foreground">{detail}</span>}
      <span className="ml-auto shrink-0 text-faint-foreground">{resultOf(part)}</span>
    </li>
  );
}

function dotColor(state: ChatToolPart['state'], running: boolean): string {
  if (running) return 'animate-pulse bg-primary';
  if (state === 'output-available') return 'bg-success';
  return state === 'output-error' ? 'bg-error' : 'bg-faint-foreground';
}

function resultOf(part: ChatToolPart): string {
  if (part.state === 'output-available') return `${part.output.items.length} found`;
  return part.state === 'output-error' ? 'failed' : '';
}

/** `{ place: 'Sài Gòn', timeFrom: '18:00' }` becomes `Sài Gòn, 18:00`. */
function describeInput(input: Record<string, unknown> | undefined): string {
  const words = Object.values(input ?? {}).filter((value) => typeof value === 'string');
  return [...new Set(words)].join(', ');
}
