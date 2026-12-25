import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSession, type SessionUser } from '@/features/auth/session';
import { AdminLayout } from '@/layouts/admin-layout';
import { createTestQueryClient } from '../render';

vi.mock('@/features/auth/session', async () => {
  const actual =
    await vi.importActual<typeof import('@/features/auth/session')>('@/features/auth/session');
  return { ...actual, useSession: vi.fn() };
});

const adminUser: SessionUser = {
  id: 'u-admin',
  email: 'admin@cinema.local',
  fullName: 'Admin User',
  role: 'admin',
  cinemaId: null,
  phone: null,
  dateOfBirth: null,
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

function renderAdmin(initialEntry: string) {
  vi.mocked(useSession).mockReturnValue({
    user: adminUser,
    status: 'authenticated',
  });
  const router = createMemoryRouter(
    [
      {
        path: '/admin',
        element: <AdminLayout />,
        children: [
          { index: true, element: <div>Overview body</div> },
          { path: 'movies', element: <div>Movies body</div> },
          { path: 'movies/new', element: <div>New movie body</div> },
        ],
      },
    ],
    { initialEntries: [initialEntry] },
  );
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('AdminLayout', () => {
  afterEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders a three-level breadcrumb for nested admin routes', () => {
    renderAdmin('/admin/movies/new');

    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(nav).toHaveTextContent('Admin');
    expect(nav).toHaveTextContent('Movies');
    expect(nav).toHaveTextContent('New movie');
    expect(within(nav).getByRole('link', { name: 'Admin' })).toHaveAttribute('href', '/admin');
    expect(within(nav).getByRole('link', { name: 'Movies' })).toHaveAttribute(
      'href',
      '/admin/movies',
    );
  });

  it('persists collapsed sidebar state across reloads', () => {
    const first = renderAdmin('/admin');

    const toggle = screen.getByRole('button', { name: 'Collapse sidebar' });
    fireEvent.click(toggle);
    expect(window.localStorage.getItem('admin-sidebar-collapsed')).toBe('1');
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();

    first.unmount();

    renderAdmin('/admin');
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
  });
});
