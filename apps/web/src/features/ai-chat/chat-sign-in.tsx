import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { loginPath } from '@/features/auth/return-to';
import { ChatHeader, CloseButton } from './chat-header';
import { ChatOrb } from './chat-orb';

export function ChatSignIn({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('public');
  const { pathname, search } = useLocation();

  return (
    <>
      <ChatHeader>
        <CloseButton onClick={onClose} />
      </ChatHeader>
      <div className="flex flex-1 flex-col items-center justify-center gap-5 px-8 text-center">
        <ChatOrb className="size-16" />
        <div className="space-y-2">
          <h3 className="text-xl font-bold">{t('Your movie night starts here')}</h3>
          <p className="text-sm/6 text-muted-foreground">
            {t('Sign in to ask what is on, compare showtimes and check ticket prices.')}
          </p>
        </div>
        <Button asChild>
          <Link to={loginPath(pathname + search)}>{t('Sign in to chat')}</Link>
        </Button>
      </div>
    </>
  );
}
