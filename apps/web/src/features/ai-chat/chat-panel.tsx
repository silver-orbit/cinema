import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useSession } from '@/features/auth/session';
import { cn } from '@/lib/cn';
import { ChatSession } from './chat-session';
import { CloseButton, ExpandButton } from './chat-header';
import { ChatSignIn } from './chat-sign-in';

type ChatPanelProps = { open: boolean; onClose: () => void };

/** Stays mounted while closed so an answer in progress is kept. */
export function ChatPanel({ open, onClose }: ChatPanelProps) {
  const { t } = useTranslation('public');
  const { user, status } = useSession();
  const panelRef = useRef<HTMLElement>(null);
  const [wide, setWide] = useState(false);

  useEffect(() => {
    if (!open) return;
    const input = panelRef.current?.querySelector('textarea');
    // The input cannot take focus behind the chat history, the panel always can.
    panelRef.current?.focus();
    input?.focus();
  }, [open]);

  function handleKeyDown(event: KeyboardEvent) {
    // Escape also cancels a word that an input method is composing.
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) onClose();
  }

  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      // Not `hidden`: that would reset the scroll position and replay the animations.
      style={{ visibility: open ? 'visible' : 'hidden' }}
      aria-label={t('CVA assistant')}
      onKeyDown={handleKeyDown}
      className={cn(
        'fixed inset-0 z-50 overflow-hidden bg-deep outline-none transition-[width,height] duration-300 ease-out motion-reduce:transition-none sm:inset-auto sm:right-6 sm:bottom-6 sm:rounded-3xl sm:border sm:border-white/10 sm:shadow-[0_20px_48px_-8px_rgb(0_0_0/0.7),0_0_36px_var(--color-surface-2)]',
        // 8rem leaves the site header visible.
        wide
          ? 'sm:h-[calc(100dvh-8rem)] sm:w-[min(860px,calc(100vw-3rem))]'
          : 'sm:h-[min(720px,calc(100dvh-8rem))] sm:w-[420px]',
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 -top-40 h-72 bg-radial from-primary/20 to-transparent to-70%"
      />
      <div className="relative flex h-full flex-col">
        {status === 'loading' ? null : user ? (
          <ChatSession
            key={user.id}
            user={user}
            controls={
              <>
                <ExpandButton wide={wide} onClick={() => setWide(!wide)} />
                <CloseButton onClick={onClose} />
              </>
            }
          />
        ) : (
          <ChatSignIn onClose={onClose} />
        )}
      </div>
    </section>
  );
}
