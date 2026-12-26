import { lazy, Suspense, useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { useSession } from '@/features/auth/session';
import { ChatErrorBoundary } from './chat-error-boundary';
import { ChatLauncher } from './chat-launcher';
import { forgetConversations } from './current-conversation';

const ChatPanel = lazy(() => import('./chat-panel').then((m) => ({ default: m.ChatPanel })));

const BOOKING_PATH = /^\/(showtimes\/[^/]+|checkout)\//;
/** Below Tailwind's `sm` the panel covers the whole page. */
const FULL_SCREEN_QUERY = '(width < 40rem)';

/** Floating assistant. Away while booking, where the page has its own bottom bar. */
export function ChatWidget() {
  const { pathname } = useLocation();
  const { user, status } = useSession();
  const [open, setOpen] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  const [closedByUser, setClosedByUser] = useState(false);
  const [seen, setSeen] = useState({ pathname, userId: user?.id });
  const isBooking = BOOKING_PATH.test(pathname);

  if (seen.pathname !== pathname || seen.userId !== user?.id) {
    setSeen({ pathname, userId: user?.id });
    const moved = seen.pathname !== pathname;
    // A guest who signs in keeps the panel; an account that signs out does not.
    const signedOut = seen.userId !== undefined && seen.userId !== user?.id;
    if (signedOut || (moved && (isBooking || isFullScreen()))) {
      setOpen(false);
      setClosedByUser(false);
    }
  }

  useEffect(() => {
    if (status === 'unauthenticated') forgetConversations();
  }, [status]);

  function show() {
    setEverOpened(true);
    setOpen(true);
  }

  function close() {
    setOpen(false);
    setClosedByUser(true);
  }

  return (
    <ChatErrorBoundary>
      {everOpened && (
        <Suspense fallback={null}>
          <ChatPanel open={open} onClose={close} />
        </Suspense>
      )}
      {!open && !isBooking && (
        <ChatLauncher isNew={!everOpened} autoFocus={closedByUser} onClick={show} />
      )}
    </ChatErrorBoundary>
  );
}

function isFullScreen(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(FULL_SCREEN_QUERY).matches;
}
