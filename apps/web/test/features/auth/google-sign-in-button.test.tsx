import { render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  delete window.google;
  document.head.querySelectorAll('script[src*="accounts.google.com/gsi/client"]').forEach((el) => {
    el.remove();
  });
});

describe('GoogleSignInButton', () => {
  it('loads the GIS script with hl=en and passes locale en to renderButton', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client-id');

    const initialize = vi.fn();
    const renderButton = vi.fn();
    window.google = {
      accounts: {
        id: {
          initialize,
          renderButton,
        },
      },
    };

    const { GoogleSignInButton } = await import('@/features/auth/google-sign-in-button');
    const onCredential = vi.fn();
    render(<GoogleSignInButton text="signup_with" onCredential={onCredential} />);

    const script = document.head.querySelector<HTMLScriptElement>(
      'script[src*="accounts.google.com/gsi/client"]',
    );
    expect(script).not.toBeNull();
    expect(script?.src).toBe('https://accounts.google.com/gsi/client?hl=en');

    script?.onload?.(new Event('load'));

    await waitFor(() => {
      expect(initialize).toHaveBeenCalledWith(
        expect.objectContaining({ client_id: 'test-client-id' }),
      );
      expect(renderButton).toHaveBeenCalledWith(
        expect.any(HTMLElement),
        expect.objectContaining({
          text: 'signup_with',
          locale: 'en',
        }),
      );
    });
  });
});
