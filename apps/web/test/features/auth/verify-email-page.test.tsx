import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, type InitialEntry } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/client';
import { signIn, useSession } from '@/features/auth/session';
import { resendVerificationEmail, verifyEmail } from '@/features/auth/verify-email.api';
import { VerifyEmailPage } from '@/features/auth/verify-email-page';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('@/features/auth/verify-email.api', () => ({
  verifyEmail: vi.fn(),
  resendVerificationEmail: vi.fn(),
  useVerifyEmail: () => useMutation({ mutationFn: (body: never) => verifyEmail(body) }),
  useResendVerificationEmail: () =>
    useMutation({ mutationFn: (body: never) => resendVerificationEmail(body) }),
}));

const verifyEmailMock = vi.mocked(verifyEmail);
const resendMock = vi.mocked(resendVerificationEmail);
const signInMock = vi.mocked(signIn);
const useSessionMock = vi.mocked(useSession);

const accessTokenResponse = {
  success: true,
  data: { accessToken: 'token-a', tokenType: 'Bearer', expiresIn: 900 },
};

const me = {
  id: 'u1',
  email: 'member@cts.vn',
  fullName: 'Member',
  phone: null,
  dateOfBirth: null,
  role: 'customer' as const,
  emailVerified: true,
  hasPassword: true,
  createdAt: '2026-01-01T00:00:00Z',
};

function renderAt(entry: string | InitialEntry) {
  const router = createMemoryRouter(
    [
      { path: '/verify-email', element: <VerifyEmailPage /> },
      { path: '*', element: <div>Elsewhere</div> },
    ],
    { initialEntries: [entry] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function fillCode(code: string) {
  const group = screen.getByRole('group', { name: 'Verification code' });
  const box = within(group).getAllByRole('textbox')[0];
  fireEvent.paste(box, { clipboardData: { getData: () => code } });
}

beforeEach(() => {
  vi.clearAllMocks();
  useSessionMock.mockReturnValue({ user: null, status: 'unauthenticated' });
  signInMock.mockResolvedValue(me);
});

describe('VerifyEmailPage entry guards', () => {
  it('redirects to /register when the email param is missing, keeping returnTo', async () => {
    const router = renderAt('/verify-email?returnTo=%2Fmovies%3Fpage%3D2');

    await waitFor(() => expect(router.state.location.pathname).toBe('/register'));
    expect(router.state.location.search).toBe('?returnTo=%2Fmovies%3Fpage%3D2');
  });

  it('redirects an authenticated user to the safe returnTo', async () => {
    useSessionMock.mockReturnValue({ user: me, status: 'authenticated' });
    const router = renderAt('/verify-email?email=a%40b.c&returnTo=%2F%2Fevil.com');

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });
});

describe('VerifyEmailPage verify flow', () => {
  it('verifies, signs in and navigates to returnTo', async () => {
    verifyEmailMock.mockResolvedValue(accessTokenResponse as never);
    const router = renderAt('/verify-email?email=member%40cts.vn&returnTo=%2Fmovies');

    expect(await screen.findByRole('heading', { name: 'Verify your email' })).toBeInTheDocument();
    fillCode('123456');
    fireEvent.click(screen.getByRole('button', { name: 'Verify email' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/movies'));
    expect(verifyEmailMock).toHaveBeenCalledWith({ email: 'member@cts.vn', code: '123456' });
    expect(signInMock).toHaveBeenCalledWith(accessTokenResponse);
  });

  it.each([
    ['AUTH.OTP_INVALID', 'The code is invalid or expired. Please try again.'],
    [
      'AUTH.OTP_ATTEMPTS_EXCEEDED',
      'Too many incorrect attempts. Request a new code and try again.',
    ],
  ])('shows %s as a field error under the code', async (code, message) => {
    verifyEmailMock.mockRejectedValue(new ApiError(422, code, 'raw'));
    renderAt('/verify-email?email=member%40cts.vn');

    await screen.findByRole('heading', { name: 'Verify your email' });
    fillCode('123456');
    fireEvent.click(screen.getByRole('button', { name: 'Verify email' }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(signInMock).not.toHaveBeenCalled();
  });

  it('shows a banner for a banned account', async () => {
    verifyEmailMock.mockRejectedValue(new ApiError(403, 'AUTH.ACCOUNT_BANNED', 'banned'));
    renderAt('/verify-email?email=member%40cts.vn');

    await screen.findByRole('heading', { name: 'Verify your email' });
    fillCode('123456');
    fireEvent.click(screen.getByRole('button', { name: 'Verify email' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This account has been locked. Contact support for help.',
    );
  });
});

describe('VerifyEmailPage resend', () => {
  it('resumes the countdown from codeSentAt in location state', async () => {
    renderAt({
      pathname: '/verify-email',
      search: '?email=member%40cts.vn',
      state: { codeSentAt: Date.now() - 20_000 },
    });

    await screen.findByRole('heading', { name: 'Verify your email' });
    const resend = screen.getByRole('button', { name: /Resend code \(\d+s\)/ });
    expect(resend).toBeDisabled();
    expect(resend).toHaveTextContent(/Resend code \((39|40|41)s\)/);
  });

  it('on resend success shows the notice and a fresh 60s cooldown', async () => {
    resendMock.mockResolvedValue(undefined as never);
    renderAt('/verify-email?email=member%40cts.vn');

    await screen.findByRole('heading', { name: 'Verify your email' });
    fireEvent.click(screen.getByRole('button', { name: 'Resend code' }));

    expect(await screen.findByRole('button', { name: 'Resend code (60s)' })).toBeDisabled();
    expect(await screen.findByRole('status')).toHaveTextContent(
      'We sent a new code to member@cts.vn.',
    );
  });

  it('honours Retry-After seconds on a 429 resend error', async () => {
    resendMock.mockRejectedValue(
      new ApiError(429, 'TOO_MANY_REQUESTS', 'Slow down', [], undefined, 42),
    );
    renderAt('/verify-email?email=member%40cts.vn');

    await screen.findByRole('heading', { name: 'Verify your email' });
    fireEvent.click(screen.getByRole('button', { name: 'Resend code' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You can request a new code in 42 seconds.',
    );
    expect(screen.getByRole('button', { name: 'Resend code (42s)' })).toBeDisabled();
  });

  it('shows the mapped message when OTP_RESEND_TOO_SOON has no cooldown info', async () => {
    resendMock.mockRejectedValue(new ApiError(429, 'AUTH.OTP_RESEND_TOO_SOON', 'raw'));
    renderAt('/verify-email?email=member%40cts.vn');

    await screen.findByRole('heading', { name: 'Verify your email' });
    fireEvent.click(screen.getByRole('button', { name: 'Resend code' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A code was sent recently. Wait a moment and try again.',
    );
  });
});
