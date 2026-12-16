import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Me, PasswordOptionsAction, Session } from '@/api/generated/model';
import { AccountSecurityPage } from '@/features/account/security-page';
import { signOut, updateSessionUser } from '@/features/auth/session';
import { renderWithProviders } from '../../render';

vi.mock('@/features/auth/session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/auth/session')>();
  return {
    ...actual,
    signOut: vi.fn(),
    updateSessionUser: vi.fn(),
  };
});

const signOutMock = vi.mocked(signOut);
const updateSessionUserMock = vi.mocked(updateSessionUser);

const sampleMe: Me = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'member@example.com',
  fullName: 'Nguyen Van A',
  phone: '0901234567',
  dateOfBirth: '1999-05-20',
  role: 'customer',
  cinemaId: null,
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00Z',
};

const sampleSessions: Session[] = [
  {
    id: 'sess-old',
    device: 'Safari on iPhone',
    ipAddress: null,
    createdAt: '2026-05-01T08:00:00Z',
    lastUsedAt: '2026-06-01T08:00:00Z',
    current: false,
  },
  {
    id: 'sess-current',
    device: 'Chrome on Windows',
    ipAddress: '14.161.22.9',
    createdAt: '2026-06-01T09:00:00Z',
    lastUsedAt: '2026-06-02T09:00:00Z',
    current: true,
  },
  {
    id: 'sess-recent',
    device: 'Firefox on macOS',
    ipAddress: '171.224.8.40',
    createdAt: '2026-06-02T07:00:00Z',
    lastUsedAt: '2026-06-03T12:00:00Z',
    current: false,
  },
];

const jsonResponse = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

const emptyResponse = (status = 204) => new Response(null, { status });

function mockApi(
  overrides: {
    me?: Me;
    sessions?: Session[];
    passwordAction?: PasswordOptionsAction;
    onRequest?: (url: string, init?: RequestInit) => Response | Promise<Response> | undefined;
  } = {},
) {
  let sessions = [...(overrides.sessions ?? sampleSessions)];
  const me = overrides.me ?? sampleMe;
  const passwordAction = overrides.passwordAction ?? 'change';

  const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
    const custom = overrides.onRequest?.(input, init);
    if (custom) return Promise.resolve(custom);

    const method = (init?.method ?? 'GET').toUpperCase();
    if (input.endsWith('/me') && method === 'GET') {
      return Promise.resolve(jsonResponse({ success: true, data: me }));
    }
    if (input.endsWith('/me/sessions') && method === 'GET') {
      return Promise.resolve(jsonResponse({ success: true, data: sessions }));
    }
    if (input.endsWith('/auth/password/options') && method === 'GET') {
      return Promise.resolve(jsonResponse({ success: true, data: { action: passwordAction } }));
    }
    if (input.endsWith('/auth/password/change') && method === 'POST') {
      sessions = sessions.filter((item) => item.current);
      return Promise.resolve(emptyResponse(204));
    }
    if (input.includes('/me/sessions/') && method === 'DELETE') {
      const id = decodeURIComponent(input.split('/me/sessions/')[1] ?? '');
      sessions = sessions.filter((item) => item.id !== id);
      return Promise.resolve(emptyResponse(204));
    }
    return Promise.resolve(jsonResponse({ success: true }));
  });

  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function enterOtpCode(code: string) {
  const otpGroup = screen.getByRole('group', { name: 'Verification code' });
  const digits = within(otpGroup).getAllByRole('textbox');
  fireEvent.paste(digits[0], {
    clipboardData: { getData: () => code },
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  signOutMock.mockReset();
  updateSessionUserMock.mockReset();
});

describe('AccountSecurityPage', () => {
  it('fetches GET /auth/password/options on click, handles loading/error retry, and guides to Forgot password when action is set_via_email', async () => {
    let optionsAttempt = 0;
    let resolvePending!: (res: Response) => void;

    const fetchMock = mockApi({
      onRequest: (url, init) => {
        if (url.endsWith('/auth/password/options') && (init?.method ?? 'GET') === 'GET') {
          optionsAttempt += 1;
          if (optionsAttempt === 1) {
            return new Promise<Response>((resolve) => {
              resolvePending = resolve;
            });
          }
          return jsonResponse({ success: true, data: { action: 'set_via_email' } });
        }
        return undefined;
      },
    });

    renderWithProviders(<AccountSecurityPage />, { path: '/account/security' });

    const triggerBtn = await screen.findByRole('button', { name: 'Change password' });
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).endsWith('/auth/password/options')),
    ).toBe(false);

    // 1. Clicking starts loading and disables the button
    fireEvent.click(triggerBtn);
    const checkingBtn = await screen.findByRole('button', { name: 'Checking...' });
    expect(checkingBtn).toBeDisabled();
    expect(checkingBtn).toHaveAttribute('aria-busy', 'true');

    // 2. First response fails -> shows error alert with Try again
    resolvePending(
      jsonResponse({ success: false, code: 'SERVICE_UNAVAILABLE', message: 'Down' }, 503),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The service is temporarily unavailable. Please try again later.',
    );

    // 3. Retry succeeds with set_via_email -> shows Forgot password link without auto-sending OTP
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    const forgotLink = await screen.findByRole('link', { name: 'Forgot password' });
    expect(forgotLink).toHaveAttribute('href', '/forgot-password');
    expect(screen.queryByLabelText(/Current password/i)).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).endsWith('/auth/password/forgot')),
    ).toBe(false);
  });

  it('opens the change-password form when options returns change, submits, clears form, shows toast, and keeps only the current device', async () => {
    mockApi({ passwordAction: 'change' });
    const toastSuccess = vi.spyOn(toast, 'success');

    renderWithProviders(<AccountSecurityPage />, { path: '/account/security' });

    expect(await screen.findByText('Firefox on macOS')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));

    const currentInput = await screen.findByLabelText(/Current password/i);
    expect(currentInput).toHaveFocus();
    const newInput = screen.getByLabelText(/^New password/i);
    const confirmInput = screen.getByLabelText(/Confirm new password/i);

    fireEvent.change(currentInput, { target: { value: 'OldPassword123!' } });
    fireEvent.change(newInput, { target: { value: 'NewPassword456!' } });
    fireEvent.change(confirmInput, { target: { value: 'NewPassword456!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));

    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith('Password changed');
    });

    expect(currentInput).toHaveValue('');
    expect(newInput).toHaveValue('');
    expect(confirmInput).toHaveValue('');
    await waitFor(() => {
      expect(screen.queryByText('Firefox on macOS')).not.toBeInTheDocument();
      expect(screen.queryByText('Safari on iPhone')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Chrome on Windows')).toBeInTheDocument();
  });

  it('shows AUTH.CURRENT_PASSWORD_INVALID under current password and AUTH.PASSWORD_UNCHANGED under new password', async () => {
    let attempt = 0;
    mockApi({
      onRequest: (url, init) => {
        if (url.endsWith('/auth/password/change') && init?.method === 'POST') {
          attempt += 1;
          if (attempt === 1) {
            return jsonResponse(
              { success: false, code: 'AUTH.CURRENT_PASSWORD_INVALID', message: 'Wrong password' },
              422,
            );
          }
          return jsonResponse(
            { success: false, code: 'AUTH.PASSWORD_UNCHANGED', message: 'Unchanged' },
            422,
          );
        }
        return undefined;
      },
    });

    renderWithProviders(<AccountSecurityPage />, { path: '/account/security' });

    fireEvent.click(await screen.findByRole('button', { name: 'Change password' }));
    const currentInput = await screen.findByLabelText(/Current password/i);
    const newInput = screen.getByLabelText(/^New password/i);
    const confirmInput = screen.getByLabelText(/Confirm new password/i);

    fireEvent.change(currentInput, { target: { value: 'WrongPassword1!' } });
    fireEvent.change(newInput, { target: { value: 'NewPassword456!' } });
    fireEvent.change(confirmInput, { target: { value: 'NewPassword456!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));

    expect(await screen.findByText('Current password is incorrect.')).toBeInTheDocument();
    expect(currentInput).toHaveAttribute('aria-invalid', 'true');
    expect(currentInput).toHaveAccessibleDescription('Current password is incorrect.');

    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));

    expect(
      await screen.findByText('New password must be different from your current password.'),
    ).toBeInTheDocument();
    expect(newInput).toHaveAttribute('aria-invalid', 'true');
    expect(newInput).toHaveAccessibleDescription(
      'New password must be different from your current password.',
    );
  });

  it('handles email change errors, OTP resend countdown, and updates email on confirm', async () => {
    let emailReqCount = 0;
    let confirmCount = 0;
    const updatedMe: Me = { ...sampleMe, email: 'updated@example.com', emailVerified: true };

    mockApi({
      onRequest: (url, init) => {
        if (url.endsWith('/me/email') && init?.method === 'POST') {
          emailReqCount += 1;
          if (emailReqCount === 1) {
            return jsonResponse(
              { success: false, code: 'USER.EMAIL_UNCHANGED', message: 'Same email' },
              422,
            );
          }
          if (emailReqCount === 2) {
            return emptyResponse(202);
          }
          if (emailReqCount === 3) {
            return jsonResponse(
              { success: false, code: 'AUTH.OTP_RESEND_TOO_SOON', message: 'Too soon' },
              429,
              { 'Retry-After': '30' },
            );
          }
          return emptyResponse(202);
        }
        if (url.endsWith('/me/email/confirm') && init?.method === 'POST') {
          confirmCount += 1;
          if (confirmCount === 1) {
            return jsonResponse(
              { success: false, code: 'AUTH.OTP_INVALID', message: 'Bad code' },
              422,
            );
          }
          if (confirmCount === 2) {
            return jsonResponse(
              { success: false, code: 'AUTH.OTP_ATTEMPTS_EXCEEDED', message: 'Too many' },
              422,
            );
          }
          if (confirmCount === 3) {
            return jsonResponse(
              { success: false, code: 'USER.EMAIL_TAKEN', message: 'Taken' },
              409,
            );
          }
          return jsonResponse({ success: true, data: updatedMe }, 200);
        }
        return undefined;
      },
    });
    const toastSuccess = vi.spyOn(toast, 'success');

    renderWithProviders(<AccountSecurityPage />, { path: '/account/security' });

    const newEmailInput = await screen.findByLabelText(/New email/i);

    // 1. USER.EMAIL_UNCHANGED on step 1
    fireEvent.change(newEmailInput, { target: { value: 'member@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    expect(
      await screen.findByText('New email must be different from your current email.'),
    ).toBeInTheDocument();

    // 2. Successful 202 transitions to OTP step with 60s countdown and moves focus
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.change(newEmailInput, { target: { value: 'updated@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));

    const stepHeading = await screen.findByRole('heading', { name: 'Verify your new email' });
    expect(stepHeading).toHaveFocus();
    expect(screen.getByRole('button', { name: /Resend code \(60s\)/i })).toBeDisabled();

    // 3. AUTH.OTP_INVALID, AUTH.OTP_ATTEMPTS_EXCEEDED, USER.EMAIL_TAKEN
    enterOtpCode('123456');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm email' }));
    expect(
      await screen.findByText('The code is invalid or expired. Please try again.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm email' }));
    expect(
      await screen.findByText('Too many incorrect attempts. Request a new code and try again.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm email' }));
    expect(
      await screen.findByText('This email is already registered. Sign in instead.'),
    ).toBeInTheDocument();

    // 4. Advance 60s, test AUTH.OTP_RESEND_TOO_SOON with Retry-After locking button
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    const resendBtn = screen.getByRole('button', { name: 'Resend code' });
    expect(resendBtn).toBeEnabled();

    fireEvent.click(resendBtn);
    expect(
      await screen.findByText('Too many requests. Try again in 30 seconds.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Resend code \(30s\)/i })).toBeDisabled();

    // 5. Advance 30s, resend succeeds and clears OTP input
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Resend code' }));
    expect(await screen.findByText('A new verification code has been sent.')).toBeInTheDocument();
    const firstOtpBox = within(
      screen.getByRole('group', { name: 'Verification code' }),
    ).getAllByRole('textbox')[0];
    expect(firstOtpBox).toHaveValue('');

    // 6. Confirm succeeds, updates email on page and syncs session user
    enterOtpCode('654321');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm email' }));

    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith('Email updated');
    });
    expect(await screen.findByText('updated@example.com')).toBeInTheDocument();
    expect(updateSessionUserMock).toHaveBeenCalledWith(updatedMe);
  });

  it('sorts devices with current first, confirms single-device sign-out, and removes the row', async () => {
    mockApi();
    const toastSuccess = vi.spyOn(toast, 'success');

    renderWithProviders(<AccountSecurityPage />, { path: '/account/security' });

    await screen.findByText('Chrome on Windows');
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Chrome on Windows');
    expect(items[0]).toHaveTextContent('This device');
    expect(within(items[0]).queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
    expect(items[1]).toHaveTextContent('Firefox on macOS');
    expect(items[2]).toHaveTextContent('Safari on iPhone');

    // Click Sign out on Firefox on macOS -> ConfirmDialog appears
    fireEvent.click(within(items[1]).getByRole('button', { name: 'Sign out' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Sign out of this device?');
    expect(dialog).toHaveTextContent('Firefox on macOS');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out' }));

    await waitFor(() => {
      expect(toastSuccess).toHaveBeenCalledWith('Device signed out');
    });
    await waitFor(() => {
      expect(screen.queryByText('Firefox on macOS')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Chrome on Windows')).toBeInTheDocument();
    expect(screen.getByText('Safari on iPhone')).toBeInTheDocument();
  });

  it('confirms Sign out of all devices, calls signOut({ all: true }), and navigates to /login', async () => {
    mockApi();
    signOutMock.mockResolvedValue(undefined);
    const toastSuccess = vi.spyOn(toast, 'success');

    renderWithProviders(
      <Routes>
        <Route path="/account/security" element={<AccountSecurityPage />} />
        <Route path="/login" element={<h1>Login Destination</h1>} />
      </Routes>,
      { path: '/account/security' },
    );

    const signOutAllButton = await screen.findByRole('button', { name: 'Sign out of all devices' });
    fireEvent.click(signOutAllButton);

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Sign out of all devices?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out of all devices' }));

    await waitFor(() => {
      expect(signOutMock).toHaveBeenCalledWith({ all: true });
    });
    expect(toastSuccess).toHaveBeenCalledWith('Signed out of all devices');
    expect(await screen.findByRole('heading', { name: 'Login Destination' })).toBeInTheDocument();
  });
});
