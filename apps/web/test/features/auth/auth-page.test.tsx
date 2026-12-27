import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/client';
import { login, register } from '@/api/generated/endpoints/auth/auth';
import { AuthPage } from '@/features/auth/auth-page';
import { signIn, useSession } from '@/features/auth/session';
import { setAppLanguage } from '@/i18n';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('@/api/generated/endpoints/auth/auth', () => ({
  login: vi.fn(),
  signInWithGoogle: vi.fn(),
  register: vi.fn(),
}));

const loginMock = vi.mocked(login);
const registerMock = vi.mocked(register);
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
  cinemaId: null,
  emailVerified: true,
  hasPassword: true,
  createdAt: '2026-01-01T00:00:00Z',
};

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/login', element: <AuthPage /> },
      { path: '/register', element: <AuthPage /> },
      { path: '*', element: <div>Elsewhere</div> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function fillLoginForm(email = 'member@cts.vn', password = 'secret123') {
  fireEvent.change(screen.getByLabelText(/Email/), { target: { value: email } });
  fireEvent.change(screen.getByLabelText(/Password/), { target: { value: password } });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

beforeEach(() => {
  vi.clearAllMocks();
  useSessionMock.mockReturnValue({ user: null, status: 'unauthenticated' });
  signInMock.mockResolvedValue(me);
});

describe('AuthPage login', () => {
  it('signs in and navigates to the safe returnTo', async () => {
    loginMock.mockResolvedValue(accessTokenResponse as never);
    const router = renderAt('/login?returnTo=%2Fmovies%3Fpage%3D2');

    fillLoginForm();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/movies'));
    expect(router.state.location.search).toBe('?page=2');
    expect(signInMock).toHaveBeenCalledWith(accessTokenResponse);
  });

  it('falls back to / for a hostile returnTo', async () => {
    loginMock.mockResolvedValue(accessTokenResponse as never);
    const router = renderAt('/login?returnTo=%2F%2Fevil.com');

    fillLoginForm();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });

  it('shows the mapped message for invalid credentials and does not sign in', async () => {
    loginMock.mockRejectedValue(new ApiError(401, 'AUTH.INVALID_CREDENTIALS', 'nope'));
    renderAt('/login');

    fillLoginForm();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password.');
    expect(signInMock).not.toHaveBeenCalled();
  });

  it('navigates to /verify-email on AUTH.EMAIL_NOT_VERIFIED', async () => {
    loginMock.mockRejectedValue(new ApiError(403, 'AUTH.EMAIL_NOT_VERIFIED', 'unverified'));
    const router = renderAt('/login');

    fillLoginForm('new@cts.vn');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/verify-email'));
    expect(router.state.location.search).toBe('?email=new%40cts.vn');
  });

  it('disables the submit while the request is pending', async () => {
    loginMock.mockReturnValue(new Promise(() => {}) as never);
    renderAt('/login');

    fillLoginForm();
    const submit = screen.getByRole('button', { name: 'Sign in' });
    fireEvent.click(submit);

    const pending = await screen.findByRole('button', { name: 'Signing in…' });
    expect(pending).toBeDisabled();
    expect(screen.getByLabelText(/Email/)).toBeDisabled();
  });
});

describe('AuthPage tabs and register', () => {
  it('switches tabs by navigating and keeps the search string', async () => {
    const router = renderAt('/login?returnTo=%2Fmovies');

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Sign up' }), {
      button: 0,
      ctrlKey: false,
    });

    await waitFor(() => expect(router.state.location.pathname).toBe('/register'));
    expect(router.state.location.search).toBe('?returnTo=%2Fmovies');
    expect(await screen.findByLabelText(/Full name/)).toBeInTheDocument();
  });

  it('navigates to /verify-email after a successful register', async () => {
    registerMock.mockResolvedValue({
      success: true,
      data: { email: 'new@cts.vn' },
      message: 'Registered',
      timestamp: '2026-01-01T00:00:00Z',
    });
    const router = renderAt('/register');

    fireEvent.change(screen.getByLabelText(/Full name/), { target: { value: 'New User' } });
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'new@cts.vn' } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: 'secret123' } });
    fireEvent.change(screen.getByLabelText(/Confirm password/), { target: { value: 'secret123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/verify-email'));
    expect(router.state.location.search).toBe('?email=new%40cts.vn');
    expect(router.state.location.state).toMatchObject({ codeSentAt: expect.any(Number) });
    expect(registerMock).toHaveBeenCalledWith({
      fullName: 'New User',
      email: 'new@cts.vn',
      password: 'secret123',
    });
  });

  it('shows EMAIL_TAKEN as a field error under the email input', async () => {
    registerMock.mockRejectedValue(new ApiError(409, 'USER.EMAIL_TAKEN', 'taken'));
    renderAt('/register');

    fireEvent.change(screen.getByLabelText(/Full name/), { target: { value: 'New User' } });
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'old@cts.vn' } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: 'secret123' } });
    fireEvent.change(screen.getByLabelText(/Confirm password/), { target: { value: 'secret123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(
      await screen.findByText('This email is already registered. Sign in instead.'),
    ).toBeInTheDocument();
    expect(signInMock).not.toHaveBeenCalled();
  });
});

describe('AuthPage trailing-slash register route', () => {
  it.each(['/register', '/register/'])(
    'shows the Sign up tab and full name field at %s',
    async (path) => {
      renderAt(path);

      expect(await screen.findByRole('tab', { name: 'Sign up' })).toHaveAttribute(
        'data-state',
        'active',
      );
      expect(await screen.findByLabelText(/Full name/)).toBeInTheDocument();
    },
  );
});

describe('AuthPage Google fallback', () => {
  it('shows a disabled Google button when the client id is not configured', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');

    renderAt('/login');
    const signInBtn = await screen.findByRole('button', { name: 'Sign in with Google' });
    expect(signInBtn).toBeDisabled();

    renderAt('/register');
    const signUpBtn = await screen.findByRole('button', { name: 'Sign up with Google' });
    expect(signUpBtn).toBeDisabled();
  });
});

describe('AuthPage session redirect', () => {
  it('redirects an authenticated user to returnTo', async () => {
    useSessionMock.mockReturnValue({ user: me, status: 'authenticated' });
    const router = renderAt('/login?returnTo=%2Fmovies%3Fpage%3D2');

    await waitFor(() => expect(router.state.location.pathname).toBe('/movies'));
  });
});

it('shows form errors in Vietnamese', async () => {
  await setAppLanguage('vi');
  renderAt('/login');
  fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));

  expect(await screen.findByText('Email không hợp lệ')).toBeInTheDocument();
  expect(screen.getByText('Vui lòng nhập mật khẩu')).toBeInTheDocument();
});
