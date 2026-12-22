import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserAdmin } from '@/api/generated/model';
import { UserDetailPage } from '@/features/users/user-detail-page';
import { UsersPage } from '@/features/users/users-page';

const USER_STAFF_ID = '11111111-1111-4111-8111-111111111111';
const USER_CUSTOMER_ID = '22222222-2222-4222-8222-222222222222';
const CINEMA_ID = '44444444-4444-4444-8444-444444444444';

const sampleUsers: UserAdmin[] = [
  {
    id: USER_STAFF_ID,
    email: 'linh.staff@ctscinema.vn',
    fullName: 'Linh Nguyen',
    phone: '0901234567',
    dateOfBirth: '1997-04-12',
    role: 'staff',
    cinemaId: CINEMA_ID,
    status: 'active',
    emailVerified: true,
    hasPassword: true,
    providers: ['password'],
    createdAt: '2026-12-15T08:00:00.000Z',
    updatedAt: '2026-12-16T09:00:00.000Z',
  },
  {
    id: USER_CUSTOMER_ID,
    email: 'nam.customer@example.com',
    fullName: 'Nam Pham',
    phone: null,
    dateOfBirth: null,
    role: 'customer',
    cinemaId: null,
    status: 'banned',
    emailVerified: false,
    hasPassword: false,
    providers: ['google'],
    createdAt: '2026-12-14T10:30:00.000Z',
    updatedAt: '2026-12-14T10:30:00.000Z',
  },
];

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function pageResponse(data: UserAdmin[] = sampleUsers, page = 1, total = data.length) {
  const totalPages = Math.max(1, Math.ceil(total / 20));
  return jsonResponse({
    success: true,
    data,
    meta: {
      total,
      page,
      limit: 20,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
    message: 'OK',
    timestamp: '2026-12-17T10:00:00.000Z',
  });
}

function mockApi(
  handler?: (url: string, init?: RequestInit) => Response | Promise<Response> | undefined,
) {
  const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
    const { pathname } = new URL(input, 'http://localhost');
    if ((init?.method ?? 'GET') !== 'GET') throw new Error(`Unexpected method: ${init?.method}`);
    if (pathname === `/api/v1/admin/users/${USER_STAFF_ID}`) {
      return Promise.resolve(jsonResponse({ success: true, data: sampleUsers[0] }));
    }
    if (pathname === `/api/v1/admin/cinemas/${CINEMA_ID}`) {
      return Promise.resolve(
        jsonResponse({
          success: true,
          data: {
            id: CINEMA_ID,
            name: 'CTS Landmark 81',
            slug: 'cts-landmark-81',
            streetAddress: '720A Dien Bien Phu',
            ward: 'Ward 22',
            province: 'Ho Chi Minh City',
            phone: '0281234567',
            status: 'active',
            createdAt: '2026-12-01T00:00:00.000Z',
            updatedAt: '2026-12-01T00:00:00.000Z',
          },
        }),
      );
    }
    if (pathname !== '/api/v1/admin/users') throw new Error(`Unexpected URL: ${input}`);
    return Promise.resolve(handler?.(input, init) ?? pageResponse());
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderAt(path = '/admin/users') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: '/admin/users', element: <UsersPage /> },
      { path: '/admin/users/:id', element: <UserDetailPage /> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('UsersPage', () => {
  it('renders users from the API without any unimplemented write buttons', async () => {
    mockApi();
    renderAt('/admin/users');

    expect(await screen.findByText('Linh Nguyen')).toBeInTheDocument();
    expect(screen.getByText('linh.staff@ctscinema.vn')).toBeInTheDocument();
    expect(screen.getByText('Nam Pham')).toBeInTheDocument();
    expect(screen.getByText('15/12/2026')).toBeInTheDocument();

    // Read-only #140: no write buttons (create, edit, ban, delete, reset password) exist.
    expect(
      screen.queryByRole('button', { name: /\b(new|create|add|edit|delete|ban|unban|reset)\b/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /\b(new|create|add|edit)\b/i }),
    ).not.toBeInTheDocument();
  });

  it('shows New employee link to /admin/users/new when signed in as admin with users:create', async () => {
    const sessionModule = await import('@/features/auth/session');
    const spy = vi.spyOn(sessionModule, 'useSession').mockReturnValue({
      status: 'authenticated',
      user: {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        email: 'admin@cinema.local',
        fullName: 'System Admin',
        phone: null,
        dateOfBirth: null,
        role: 'admin',
        cinemaId: null,
        emailVerified: true,
        createdAt: '2026-12-01T00:00:00.000Z',
      },
    });
    mockApi();
    renderAt('/admin/users?role=staff');

    const newLink = await screen.findByRole('link', { name: 'New employee' });
    expect(newLink).toHaveAttribute('href', '/admin/users/new');
    spy.mockRestore();
  });

  it('preserves role and status filters when navigating across pages', async () => {
    const fetchMock = mockApi((url) => {
      const parsed = new URL(url, 'http://localhost');
      const page = Number(parsed.searchParams.get('page') ?? '1');
      return pageResponse(sampleUsers, page, 45);
    });

    const { router } = renderAt('/admin/users?role=staff&status=active');
    await screen.findByText('Linh Nguyen');

    expect(String(fetchMock.mock.calls.at(-1)?.[0] ?? '')).toContain('role=staff');
    expect(String(fetchMock.mock.calls.at(-1)?.[0] ?? '')).toContain('status=active');
    expect(String(fetchMock.mock.calls.at(-1)?.[0] ?? '')).toContain('page=1');

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));

    await waitFor(() => {
      const lastUrl = String(fetchMock.mock.calls.at(-1)?.[0] ?? '');
      expect(lastUrl).toContain('role=staff');
      expect(lastUrl).toContain('status=active');
      expect(lastUrl).toContain('page=2');
    });
    expect(router.state.location.search).toContain('role=staff');
    expect(router.state.location.search).toContain('status=active');
    expect(router.state.location.search).toContain('page=2');
  });

  it('navigates to user detail and returns to the exact filtered page via Back and Back link', async () => {
    mockApi((url) => {
      const parsed = new URL(url, 'http://localhost');
      const page = Number(parsed.searchParams.get('page') ?? '1');
      return pageResponse(sampleUsers, page, 45);
    });

    const { router } = renderAt('/admin/users?role=staff&status=active&page=2');
    await screen.findByText('Linh Nguyen');

    fireEvent.click(screen.getByRole('link', { name: 'View Linh Nguyen' }));
    expect(await screen.findByRole('heading', { name: 'Linh Nguyen' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/admin/users/${USER_STAFF_ID}`);

    // Clicking the in-page Back link restores exact filters & page.
    const backLink = screen.getByRole('link', { name: 'Back to users' });
    expect(backLink).toHaveAttribute('href', '/admin/users?role=staff&status=active&page=2');

    // Browser Back also restores exact filters & page.
    await act(async () => {
      await router.navigate(-1);
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/admin/users');
      expect(router.state.location.search).toBe('?role=staff&status=active&page=2');
    });
  });

  it('debounces search input into q and resets page to 1 while preserving role/status', async () => {
    mockApi((url) => {
      const parsed = new URL(url, 'http://localhost');
      const page = Number(parsed.searchParams.get('page') ?? '1');
      return pageResponse(sampleUsers, page, 45);
    });

    const { router } = renderAt('/admin/users?role=staff&page=2');
    await screen.findByText('Linh Nguyen');

    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'linh' } });

    await waitFor(
      () => {
        expect(router.state.location.search).toContain('q=linh');
        expect(router.state.location.search).toContain('role=staff');
        expect(router.state.location.search).not.toContain('page=2');
      },
      { timeout: 2000 },
    );
  });

  it('writes sort to the URL when clicking a sortable column header', async () => {
    mockApi();
    const { router } = renderAt('/admin/users');
    await screen.findByText('Linh Nguyen');

    fireEvent.click(screen.getByRole('button', { name: 'Email' }));

    await waitFor(() => expect(router.state.location.search).toContain('sort=email'));
  });

  it('shows mapped error message and retries on failure', async () => {
    let attempt = 0;
    mockApi(() => {
      attempt += 1;
      if (attempt === 1) {
        return jsonResponse(
          { success: false, code: 'SERVICE_UNAVAILABLE', message: 'raw db failure' },
          503,
        );
      }
      return pageResponse();
    });

    renderAt('/admin/users');

    expect(
      await screen.findByText('The service is temporarily unavailable. Please try again later.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('raw db failure')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Linh Nguyen')).toBeInTheDocument();
  });

  it('shows empty state with Clear filters when filtered results are empty', async () => {
    mockApi(() => pageResponse([], 1, 0));
    const { router } = renderAt('/admin/users?role=admin&status=banned');

    expect(await screen.findByText('No users match your filters.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

    await waitFor(() => expect(router.state.location.search).toBe(''));
  });
});
