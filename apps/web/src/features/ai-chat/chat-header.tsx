import { History, Maximize2, Minimize2, SquarePen, X } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { ChatOrb } from './chat-orb';

type ChatHeaderProps = { busy?: boolean; subtitle?: ReactNode; children: ReactNode };

export function ChatHeader({ busy, subtitle, children }: ChatHeaderProps) {
  const { t } = useTranslation('public');

  return (
    <header className="flex items-center gap-3 border-b border-white/5 px-4 py-3">
      <ChatOrb active={busy} />
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-bold">{t('CVA Assistant')}</h2>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {subtitle ?? t('Movies, showtimes and prices')}
        </p>
      </div>
      {children}
    </header>
  );
}

export function ChatStatusLine({ waking, ready }: { waking: boolean; ready: boolean }) {
  const { t } = useTranslation('public');
  const label = waking ? t('Waking up') : ready ? t('Online') : t('Unavailable');
  const color = waking ? 'animate-pulse bg-warning' : ready ? 'bg-success' : 'bg-error';
  return (
    <>
      <span aria-hidden="true" className={cn('size-1.5 rounded-full', color)} />
      {label}
    </>
  );
}

export function HistoryButton({
  active,
  ...props
}: ComponentProps<'button'> & { active?: boolean }) {
  const { t } = useTranslation('public');

  return (
    <HeaderButton
      aria-label={t('Chat history')}
      aria-pressed={active || undefined}
      className={cn(active && 'bg-white/15 text-white')}
      {...props}
    >
      <History className="size-4" />
    </HeaderButton>
  );
}

export function NewChatButton(props: ComponentProps<'button'>) {
  const { t } = useTranslation('public');

  return (
    <HeaderButton aria-label={t('New chat')} {...props}>
      <SquarePen className="size-4" />
    </HeaderButton>
  );
}

export function ExpandButton({ wide, ...props }: ComponentProps<'button'> & { wide: boolean }) {
  const { t } = useTranslation('public');

  return (
    <HeaderButton
      aria-label={wide ? t('Make smaller') : t('Make larger')}
      className="max-sm:hidden"
      {...props}
    >
      {wide ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
    </HeaderButton>
  );
}

export function CloseButton(props: ComponentProps<'button'>) {
  const { t } = useTranslation('public');

  return (
    <HeaderButton aria-label={t('Close chat')} {...props}>
      <X className="size-5" />
    </HeaderButton>
  );
}

function HeaderButton({ className, ...props }: ComponentProps<'button'>) {
  return (
    <button
      type="button"
      className={cn(
        'grid size-9 place-items-center rounded-full text-subtle-foreground transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-30',
        className,
      )}
      {...props}
    />
  );
}
