import { fireEvent, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ForgotPassword } from '@/features/auth/forgot-password';
import { renderWithProviders } from '../render';

const jsonResponse = (body: unknown, status: number, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

function renderForgotPassword() {
  return renderWithProviders(<ForgotPassword />, { path: '/forgot-password' });
}

async function advanceToStep2(email = 'member@example.com') {
  fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: /Send verification code/i }));
  await screen.findByRole('heading', { name: 'Reset password' });
}

function fillStep2(code: string, newPassword: string, confirmPassword = newPassword) {
  const otpBoxes = screen.getAllByRole('textbox');
  fireEvent.paste(otpBoxes[0], { clipboardData: { getData: () => code } });
  fireEvent.change(screen.getByLabelText(/^New password/i), { target: { value: newPassword } });
  fireEvent.change(screen.getByLabelText(/^Confirm new password/i), {
    target: { value: confirmPassword },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('ForgotPassword', () => {
  it('stays on step 1 and shows Retry-After seconds on 429', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { success: false, code: 'TOO_MANY_REQUESTS', message: 'Rate limited' },
            429,
            { 'Retry-After': '42' },
          ),
        ),
    );

    renderForgotPassword();
    expect(screen.getByRole('link', { name: /Back to sign in/i })).toHaveAttribute(
      'href',
      '/login',
    );

    fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: 'member@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: /Send verification code/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many requests. Try again in 42 seconds.',
    );
    expect(screen.getByRole('heading', { name: 'Forgot password' })).toBeInTheDocument();
  });

  it('moves to step 2 on 202 with neutral copy, 60s resend countdown, and no localStorage persistence', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 202 })));

    const { unmount } = renderForgotPassword();
    await advanceToStep2('member@example.com');

    expect(screen.getByRole('status')).toHaveTextContent(
      'If an account exists, we sent a code to member@example.com.',
    );
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Reset password' }));
    expect(screen.getByRole('button', { name: /Resend code \(60s\)/i })).toBeDisabled();
    expect(screen.getByRole('link', { name: /Back to sign in/i })).toHaveAttribute(
      'href',
      '/login',
    );
    expect(localStorage.length).toBe(0);

    // Simulating a page refresh (remount) returns cleanly to step 1.
    unmount();
    renderForgotPassword();
    expect(screen.getByRole('heading', { name: 'Forgot password' })).toBeInTheDocument();
  });

  it('shows inline OTP errors for AUTH.OTP_INVALID and AUTH.OTP_ATTEMPTS_EXCEEDED', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(
        jsonResponse({ success: false, code: 'AUTH.OTP_INVALID', message: 'Wrong code' }, 422),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          { success: false, code: 'AUTH.OTP_ATTEMPTS_EXCEEDED', message: 'Too many tries' },
          422,
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    renderForgotPassword();
    await advanceToStep2();

    fillStep2('111111', 'new-password-123');
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));

    expect(
      await screen.findByText('The code is invalid or expired. Please try again.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));

    expect(
      await screen.findByText('Too many incorrect attempts. Request a new code and try again.'),
    ).toBeInTheDocument();
  });

  it('clears the OTP input on successful resend and locks resend on 429 Retry-After', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(
        jsonResponse(
          { success: false, code: 'AUTH.OTP_ATTEMPTS_EXCEEDED', message: 'Too many tries' },
          422,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse({ success: false, code: 'TOO_MANY_REQUESTS', message: 'Rate limited' }, 429, {
          'Retry-After': '35',
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 202 }));
    vi.stubGlobal('fetch', fetchMock);

    // Use a fast real interval via fake timers only to expire the initial 60s countdown.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderForgotPassword();
      await advanceToStep2();

      fillStep2('111111', 'new-password-123');
      fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
      expect(
        await screen.findByText('Too many incorrect attempts. Request a new code and try again.'),
      ).toBeInTheDocument();

      // Let the initial 60s cooldown expire so "Resend code" becomes clickable.
      vi.advanceTimersByTime(60_000);
      const resendBtn = await screen.findByRole('button', { name: 'Resend code' });
      expect(resendBtn).toBeEnabled();

      // 429 with Retry-After locks the resend button for 35s.
      fireEvent.click(resendBtn);
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Too many requests. Try again in 35 seconds.',
      );
      expect(screen.getByRole('button', { name: /Resend code \(35s\)/i })).toBeDisabled();

      // Once 35s elapses, resending succeeds and clears the previous OTP value and error.
      vi.advanceTimersByTime(35_000);
      fireEvent.click(await screen.findByRole('button', { name: 'Resend code' }));

      await waitFor(() => {
        expect(screen.getByText('A new code has been requested.')).toBeInTheDocument();
      });
      for (const box of screen.getAllByRole('textbox')) {
        expect(box).toHaveValue('');
      }
      expect(
        screen.queryByText('Too many incorrect attempts. Request a new code and try again.'),
      ).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows a success toast and navigates to /login when password reset succeeds', async () => {
    const toastSuccess = vi.spyOn(toast, 'success');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    const { router } = renderForgotPassword();
    await advanceToStep2('member@example.com');

    fillStep2('123456', 'new-password-123');
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login');
    });
    expect(toastSuccess).toHaveBeenCalledWith('Password reset. You can sign in now.');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v1/auth/password/reset');
  });
});
