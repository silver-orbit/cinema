import { useEffect, useRef } from 'react';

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

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';

/** Whether the Google sign-in button can render (needs the public client ID). */
export const isGoogleSignInConfigured = CLIENT_ID !== '';

let scriptPromise: Promise<void> | undefined;

function loadGisClient(): Promise<void> {
  scriptPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google sign-in'));
    document.head.append(script);
  });
  return scriptPromise;
}

type GoogleSignInButtonProps = {
  text: 'signin_with' | 'signup_with';
  onCredential: (credential: string) => void;
  disabled?: boolean;
};

/** Official GIS button. Renders nothing until VITE_GOOGLE_CLIENT_ID is configured. */
export function GoogleSignInButton({ text, onCredential, disabled }: GoogleSignInButtonProps) {
  const divRef = useRef<HTMLDivElement>(null);
  const onCredentialRef = useRef(onCredential);

  useEffect(() => {
    onCredentialRef.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    const element = divRef.current;
    if (!CLIENT_ID || !element) return;

    let cancelled = false;
    void loadGisClient().then(() => {
      if (cancelled || !window.google || !divRef.current) return;
      window.google.accounts.id.initialize({
        client_id: CLIENT_ID,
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
        locale: 'en',
      });
    });
    return () => {
      cancelled = true;
    };
  }, [text]);

  if (!isGoogleSignInConfigured) return null;

  return <div ref={divRef} aria-disabled={disabled} className="min-h-10 w-full" />;
}
