import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { getAppLanguage } from '@/i18n';

// Minimal typings for the Google Identity Services client (loaded from Google's CDN).
type CredentialResponse = { credential?: string };

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: {
            client_id: string;
            callback: (response: CredentialResponse) => void;
          }) => void;
          renderButton: (
            element: HTMLElement,
            options: {
              theme?: string;
              size?: string;
              text?: string;
              width?: number;
              locale?: string;
            },
          ) => void;
        };
      };
    };
  }
}

let scriptPromise: Promise<void> | undefined;

const GIS_CLIENT_URL = 'https://accounts.google.com/gsi/client?hl=en';

function loadGisClient(): Promise<void> {
  scriptPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_CLIENT_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google sign-in'));
    document.head.append(script);
  });
  return scriptPromise;
}

function GoogleLogo() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09A11.99 11.99 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29a7.2 7.2 0 0 1 0-4.58V6.62H1.29a12 12 0 0 0 0 10.76l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42A11.98 11.98 0 0 0 12 0 11.99 11.99 0 0 0 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z"
      />
    </svg>
  );
}

type GoogleSignInButtonProps = {
  text: 'signin_with' | 'signup_with';
  onCredential: (credential: string) => void;
  disabled?: boolean;
};

/** Official GIS button when VITE_GOOGLE_CLIENT_ID is set, a disabled stand-in otherwise. */
export function GoogleSignInButton({ text, onCredential, disabled }: GoogleSignInButtonProps) {
  const { t, i18n } = useTranslation(['account', 'common']);
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';
  const divRef = useRef<HTMLDivElement>(null);
  const onCredentialRef = useRef(onCredential);
  const activeLocale = i18n.language;

  useEffect(() => {
    onCredentialRef.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    const element = divRef.current;
    if (!clientId || !element) return;

    let cancelled = false;
    void loadGisClient().then(() => {
      if (cancelled || !window.google || !divRef.current) return;
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: (response) => {
          if (response.credential) onCredentialRef.current(response.credential);
        },
      });
      divRef.current.replaceChildren();
      window.google.accounts.id.renderButton(divRef.current, {
        theme: 'filled_black',
        size: 'large',
        text,
        width: Math.min(divRef.current.clientWidth, 400),
        locale: getAppLanguage(),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [clientId, text, activeLocale]);

  if (!clientId) {
    return (
      <Button type="button" variant="outline" disabled className="h-10 w-full">
        <GoogleLogo />
        {text === 'signup_with' ? t('Sign up with Google') : t('Sign in with Google')}
      </Button>
    );
  }

  return <div ref={divRef} aria-disabled={disabled} className="min-h-10 w-full" />;
}
