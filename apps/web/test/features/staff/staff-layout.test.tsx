import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSession } from '@/features/auth/session';
import { StaffLayout } from '@/layouts/staff-layout';
import { createTestQueryClient } from '../../render';
import {
  adminUser,
  cinemaAdmin,
  page,
  staffUser,
  stubFetch,
} from '../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const useSessionMock = vi.mocked(useSession);

function renderLayout(path = '/staff', user = staffUser) {
  useSessionMock.mockReturnValue({ user, status: 'authenticated' });
  const router = createMemoryRouter(
    [
      {
        path: '/staff',
        element: <StaffLayout />,
        children: [{ path: '*', element: <Outlet /> }],
      },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('StaffLayout', () => {
  it('shows nav entries from the staff module registry', async () => {
    vi.stubGlobal('fetch', stubFetch({ '/api/v1/admin/cinemas': () => page([cinemaAdmin]) }));
    renderLayout();

    await screen.findByRole('navigation', { name: 'Staff' });
    for (const name of ['Overview', 'Counter', 'Check-in', 'Attendance']) {
      expect(screen.getAllByRole('link', { name }).length).toBeGreaterThan(0);
    }
  });

  it('shows the working cinema name for a cinema-scoped staff user', async () => {
    vi.stubGlobal('fetch', stubFetch({ '/api/v1/admin/cinemas': () => page([cinemaAdmin]) }));
    renderLayout();
    expect(await screen.findByText('Rap Demo')).toBeInTheDocument();
  });

  it('does not show a cinema name for an admin until one is chosen', async () => {
    vi.stubGlobal('fetch', stubFetch({ '/api/v1/admin/cinemas': () => page([cinemaAdmin]) }));
    renderLayout('/staff', adminUser);
    // admin has no ?cinemaId -> no working cinema name in the header
    await screen.findByRole('button', { name: /Admin/ });
    expect(screen.queryByText('Rap Demo')).not.toBeInTheDocument();
  });
});
