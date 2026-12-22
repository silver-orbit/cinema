import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useLocation, type RouteObject } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut, useSession, type SessionUser } from '@/features/auth/session';
import { SiteHeader } from '@/layouts/site-header';
import { toast } from 'sonner';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
}));

const useSessionMock = vi.mocked(useSession);
const signOutMock = vi.mocked(signOut);

function LocationDisplay() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderAt(path: string, extraRoutes: RouteObject[] = []) {
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <>
            <SiteHeader />
            <LocationDisplay />
          </>
        ),
      },
      ...extraRoutes,
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

function mockSession(
  status: 'loading' | 'authenticated' | 'unauthenticated',
  user: SessionUser | null = null,
) {
  useSessionMock.mockReturnValue({ user, status });
}

const user: SessionUser = {
  id: 'u1',
  email: 'ada@example.com',
  fullName: 'Ada Lovelace',
  phone: null,
  dateOfBirth: null,
  role: 'customer',
  cinemaId: null,
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00Z',
};

afterEach(() => {
  vi.clearAllMocks();
});

describe('SiteHeader', () => {
  it('links the logo to home', () => {
    mockSession('unauthenticated');
    renderAt('/');

    expect(screen.getByRole('link', { name: 'CTS Cinema' })).toHaveAttribute('href', '/');
  });

  it('shows a sign-in link pointing back to the current page when unauthenticated', () => {
    mockSession('unauthenticated');
    renderAt('/movies?status=now_showing');

    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/login?returnTo=%2Fmovies%3Fstatus%3Dnow_showing',
    );
  });

  it('links the sign-in pill to the current login URL without a returnTo loop', () => {
    mockSession('unauthenticated');
    renderAt('/login?returnTo=%2Fmovies');

    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/login?returnTo=%2Fmovies',
    );
  });

  it('marks only the nav item matching path and search as current', () => {
    mockSession('unauthenticated');
    renderAt('/movies?status=now_showing');

    expect(screen.getByRole('link', { name: 'Now Showing' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Coming Soon' })).not.toHaveAttribute('aria-current');
  });

  it('shows a skeleton instead of a sign-in control while loading', () => {
    mockSession('loading');
    renderAt('/');

    expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /sign in/i })).not.toBeInTheDocument();
  });

  it('shows the account menu and signs out when authenticated', async () => {
    mockSession('authenticated', user);
    renderAt('/');

    const trigger = screen.getByRole('button', { name: /Ada Lovelace/ });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });

    expect(await screen.findByRole('menuitem', { name: 'Account' })).toHaveAttribute(
      'href',
      '/account',
    );

    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    await waitFor(() => expect(signOutMock).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/$/));
  });

  it.each(['staff', 'manager', 'admin'] as const)(
    'hides the Account menu link for %s accounts',
    async (role) => {
      mockSession('authenticated', { ...user, role });
      renderAt('/');

      const trigger = screen.getByRole('button', { name: /Ada Lovelace/ });
      fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });

      expect(await screen.findByRole('menuitem', { name: 'Sign out' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'Account' })).not.toBeInTheDocument();
    },
  );

  it.each(['staff', 'manager', 'admin'] as const)(
    'shows an Admin menu link for %s accounts',
    async (role) => {
      mockSession('authenticated', { ...user, role });
      renderAt('/');

      const trigger = screen.getByRole('button', { name: /Ada Lovelace/ });
      fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });

      expect(await screen.findByRole('menuitem', { name: 'Admin' })).toHaveAttribute(
        'href',
        '/admin',
      );
    },
  );

  it.each(['staff', 'manager', 'admin'] as const)(
    'shows a Staff workspace menu link for %s accounts',
    async (role) => {
      mockSession('authenticated', { ...user, role });
      renderAt('/');

      const trigger = screen.getByRole('button', { name: /Ada Lovelace/ });
      fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });

      expect(await screen.findByRole('menuitem', { name: 'Staff workspace' })).toHaveAttribute(
        'href',
        '/staff',
      );
    },
  );

  it('hides the Admin menu link for customers', async () => {
    mockSession('authenticated', user);
    renderAt('/');

    const trigger = screen.getByRole('button', { name: /Ada Lovelace/ });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });

    expect(await screen.findByRole('menuitem', { name: 'Sign out' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Admin' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Staff workspace' })).not.toBeInTheDocument();
  });

  it('shows an error toast and stays put when sign-out fails', async () => {
    mockSession('authenticated', user);
    signOutMock.mockRejectedValueOnce(new Error('Network request failed'));
    renderAt('/movies');

    const trigger = screen.getByRole('button', { name: /Ada Lovelace/ });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });

    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getByTestId('location')).toHaveTextContent('/movies');
  });

  it('navigates to /movies?q=... on search submit', () => {
    mockSession('unauthenticated');
    renderAt('/');

    const form = screen.getByRole('search');
    fireEvent.change(screen.getByLabelText('Search movies'), { target: { value: 'avatar' } });
    fireEvent.submit(form);

    expect(screen.getByTestId('location')).toHaveTextContent('/movies?q=avatar');
  });

  it('navigates to /movies when the search is empty', () => {
    mockSession('unauthenticated');
    renderAt('/login');

    fireEvent.submit(screen.getByRole('search'));

    expect(screen.getByTestId('location')).toHaveTextContent(/^\/movies$/);
  });

  it('opens the mobile menu and closes it after clicking a nav link', async () => {
    mockSession('unauthenticated');
    renderAt('/');

    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Now Showing' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByTestId('location')).toHaveTextContent('/movies?status=now_showing');
  });
});
