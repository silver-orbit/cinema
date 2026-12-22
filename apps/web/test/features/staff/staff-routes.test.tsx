import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSession } from '@/features/auth/session';
import { createTestQueryClient } from '../../render';
import {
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

vi.mock('@/features/staff/staff-modules', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@/features/staff/staff-modules')>();
  return {
    ...mod,
    staffModules: mod.staffModules.map((m) =>
      m.path === 'counter' ? { ...m, roles: ['manager', 'admin'] as const } : m,
    ),
  };
});

const useSessionMock = vi.mocked(useSession);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('staff module route guards', () => {
  it('blocks direct URL access when a staff user lacks the module role', async () => {
    vi.stubGlobal('fetch', stubFetch({ '/api/v1/cinemas': () => page([cinemaAdmin]) }));
    useSessionMock.mockReturnValue({ user: staffUser, status: 'authenticated' });

    const { routes } = await import('@/routes');
    const router = createMemoryRouter(routes, { initialEntries: ['/staff/counter'] });
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    expect(await screen.findByText('403')).toBeInTheDocument();
  });
});
