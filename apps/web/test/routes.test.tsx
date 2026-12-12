import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSession, type SessionUser } from '@/features/auth/session';
import { RouteError } from '@/features/public/route-error';
import { routes } from '@/routes';
import { createTestQueryClient } from './render';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const useSessionMock = vi.mocked(useSession);

const adminUser: SessionUser = {
  id: 'u1',
  email: 'admin@example.com',
  fullName: 'Admin User',
  phone: null,
  dateOfBirth: null,
  role: 'admin',
  emailVerified: true,
  hasPassword: true,
  createdAt: '2026-01-01T00:00:00Z',
};

function renderAt(path: string, routeList: RouteObject[] = routes) {
  const router = createMemoryRouter(routeList, { initialEntries: [path] });
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  useSessionMock.mockReturnValue({ user: null, status: 'unauthenticated' });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('routes', () => {
  it('lazy loads the home page in the public layout', async () => {
    renderAt('/');

    expect(await screen.findByRole('heading', { name: 'Now Showing' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'CTS Cinema' })).toHaveAttribute('href', '/');
    expect(
      screen.getByText(/Cinema Ticketing System \(CTS\)\. All rights reserved\./),
    ).toBeInTheDocument();
  });

  it('renders the sign-in page inside the public layout', async () => {
    renderAt('/login');

    expect(await screen.findByRole('heading', { name: 'Sign In' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'CTS Cinema' })).toHaveAttribute('href', '/');
  });

  it('renders the forgot-password page inside the public layout', async () => {
    renderAt('/forgot-password');

    expect(await screen.findByRole('heading', { name: 'Forgot password' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'CTS Cinema' })).toHaveAttribute('href', '/');
  });

  it('renders the forbidden page at /403', () => {
    renderAt('/403');

    expect(screen.getByRole('heading', { name: 'Access Denied' })).toBeInTheDocument();
  });

  it.each([
    ['/admin', 'Cinema Administration'],
    ['/staff', 'Ticket Check-In'],
  ])('renders the layout at %s for an admin', (path, heading) => {
    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
    renderAt(path);

    expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
  });

  it.each(['/admin', '/staff', '/account', '/account/security'])(
    'redirects %s to login when unauthenticated',
    async (path) => {
      renderAt(path);

      expect(await screen.findByRole('heading', { name: 'Sign In' })).toBeInTheDocument();
    },
  );

  it('renders the account layout with Profile and Security nav links when authenticated', async () => {
    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ success: true, data: adminUser }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );

    renderAt('/account');

    expect(await screen.findByRole('heading', { name: 'Account' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/account');
    expect(screen.getByRole('link', { name: 'Security' })).toHaveAttribute(
      'href',
      '/account/security',
    );
    vi.unstubAllGlobals();
  });

  it('renders the account security page inside the account layout when authenticated', async () => {
    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.endsWith('/me/sessions')) {
          return Promise.resolve(
            new Response(JSON.stringify({ success: true, data: [] }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            }),
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify({ success: true, data: adminUser }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        );
      }),
    );

    renderAt('/account/security');

    expect(await screen.findByRole('heading', { name: 'Password' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Email' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Devices' })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('renders the not found page with the header for unknown paths', () => {
    renderAt('/nope/deeper');

    expect(screen.getByRole('heading', { name: 'Page Not Found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'CTS Cinema' })).toHaveAttribute('href', '/');
  });

  it('renders the error page when a route throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = () => {
      throw new Error('boom');
    };
    renderAt('/', [{ path: '/', Component: Broken, ErrorBoundary: RouteError }]);

    expect(screen.getByRole('heading', { name: 'Something Went Wrong' })).toBeInTheDocument();
  });
});
