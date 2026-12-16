import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RequireAuth } from '@/features/auth/require-auth';
import { useSession, type SessionUser } from '@/features/auth/session';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const useSessionMock = vi.mocked(useSession);

function makeUser(role: SessionUser['role']): SessionUser {
  return {
    id: 'u1',
    email: 'u@example.com',
    fullName: 'User One',
    phone: null,
    dateOfBirth: null,
    role,
    cinemaId: role === 'staff' || role === 'manager' ? 'cinema-a' : null,
    emailVerified: true,
    createdAt: '2026-01-01T00:00:00Z',
  };
}

function LocationDisplay() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderGuarded(
  guardProps: {
    permission?: 'users:read';
    roles?: readonly SessionUser['role'][];
    fallback?: ReactNode;
  },
  path = '/admin?tab=users',
) {
  const router = createMemoryRouter(
    [
      {
        element: <RequireAuth {...guardProps} />,
        children: [{ path: '/admin', element: <div>Protected</div> }],
      },
      { path: '/login', element: <LocationDisplay /> },
      { path: '/403', element: <div>Forbidden</div> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('RequireAuth', () => {
  it('shows a loading indicator while the session is loading', () => {
    useSessionMock.mockReturnValue({ user: null, status: 'loading' });
    renderGuarded({ permission: 'users:read' });

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByText('Protected')).not.toBeInTheDocument();
  });

  it('renders a custom fallback while the session is loading', () => {
    useSessionMock.mockReturnValue({ user: null, status: 'loading' });
    renderGuarded({
      roles: ['customer'],
      fallback: <div role="status">Custom loading skeleton</div>,
    });

    expect(screen.getByRole('status')).toHaveTextContent('Custom loading skeleton');
    expect(screen.queryByText('Protected')).not.toBeInTheDocument();
  });

  it('redirects to login with returnTo when unauthenticated', async () => {
    useSessionMock.mockReturnValue({ user: null, status: 'unauthenticated' });
    renderGuarded({ permission: 'users:read' });

    expect(await screen.findByTestId('location')).toHaveTextContent(
      '/login?returnTo=%2Fadmin%3Ftab%3Dusers',
    );
  });

  it('redirects to /403 when the role lacks the permission', async () => {
    useSessionMock.mockReturnValue({ user: makeUser('customer'), status: 'authenticated' });
    renderGuarded({ permission: 'users:read' });

    expect(await screen.findByText('Forbidden')).toBeInTheDocument();
  });

  it('redirects to /403 when the role is not in the allowed list', async () => {
    useSessionMock.mockReturnValue({ user: makeUser('customer'), status: 'authenticated' });
    renderGuarded({ roles: ['staff', 'manager', 'admin'] });

    expect(await screen.findByText('Forbidden')).toBeInTheDocument();
  });

  it('renders children for an allowed role', () => {
    useSessionMock.mockReturnValue({ user: makeUser('admin'), status: 'authenticated' });
    renderGuarded({ permission: 'users:read' });

    expect(screen.getByText('Protected')).toBeInTheDocument();
  });

  it('renders children for a role in the allowed list', () => {
    useSessionMock.mockReturnValue({ user: makeUser('staff'), status: 'authenticated' });
    renderGuarded({ roles: ['staff', 'manager', 'admin'] });

    expect(screen.getByText('Protected')).toBeInTheDocument();
  });
});
