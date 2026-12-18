import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserAdmin } from '@/api/generated/model';
import { UserDetailPage } from '@/features/users/user-detail-page';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const CINEMA_ID = '44444444-4444-4444-8444-444444444444';

const staffUser: UserAdmin = {
  id: USER_ID,
  email: 'linh.manager@ctscinema.vn',
  fullName: 'Linh Nguyen',
  phone: '0901234567',
  dateOfBirth: '1995-08-20',
  role: 'manager',
  cinemaId: CINEMA_ID,
  status: 'active',
  emailVerified: true,
  hasPassword: true,
  providers: ['password', 'google'],
  createdAt: '2026-12-10T08:30:00.000Z',
  updatedAt: '2026-12-16T11:45:00.000Z',
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function renderAt(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: '/admin/users/:id', element: <UserDetailPage /> },
      { path: '/admin/users', element: <h1>Users list</h1> },
    ],
    { initialEntries: [path] },
  );
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('UserDetailPage', () => {
  it('loads directly on refresh, shows profile/role/status/cinema, omits auth info and tokens, and has no write buttons', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes(`/cinemas/${CINEMA_ID}`)) {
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
                phone: null,
                status: 'active',
                createdAt: '2026-12-01T00:00:00.000Z',
                updatedAt: '2026-12-01T00:00:00.000Z',
              },
            }),
          );
        }
        return Promise.resolve(jsonResponse({ success: true, data: staffUser }));
      }),
    );

    renderAt(`/admin/users/${USER_ID}`);

    expect(await screen.findByRole('heading', { name: 'Linh Nguyen' })).toBeInTheDocument();
    expect(screen.getByText('0901234567')).toBeInTheDocument();
    expect(screen.getByText('20/08/1995')).toBeInTheDocument();
    expect(screen.getAllByText('Manager').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Active').length).toBeGreaterThanOrEqual(1);
    expect(await screen.findByText(/CTS Landmark 81/)).toBeInTheDocument();
    expect(screen.getByText(CINEMA_ID)).toBeInTheDocument();
    expect(screen.getByText('10/12/2026 15:30 (UTC+7)')).toBeInTheDocument();

    // Must not expose authentication providers, password flags, or tokens.
    expect(
      screen.queryByText(/hasPassword|password|google|provider|token/i),
    ).not.toBeInTheDocument();

    // Read-only #140: no write buttons.
    expect(
      screen.queryByRole('button', { name: /edit|save|delete|ban|unban|reset|assign|change/i }),
    ).not.toBeInTheDocument();

    // Direct refresh falls back to /admin/users on Back link.
    expect(screen.getByRole('link', { name: 'Back to users' })).toHaveAttribute(
      'href',
      '/admin/users',
    );
  });

  it('shows Not assigned when user has no cinemaId and does not fetch /cinemas', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        success: true,
        data: { ...staffUser, role: 'customer', cinemaId: null, phone: null, dateOfBirth: null },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderAt(`/admin/users/${USER_ID}`);

    expect(await screen.findByText('Not assigned')).toBeInTheDocument();
    expect(screen.getAllByText('Not provided')).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows a not-found alert when the user does not exist (404 USER.NOT_FOUND)', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { success: false, code: 'USER.NOT_FOUND', message: 'User does not exist' },
            404,
          ),
        ),
    );

    renderAt(`/admin/users/${USER_ID}`);

    expect(await screen.findByText('User not found')).toBeInTheDocument();
    expect(screen.getByText(/This user could not be found/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('treats a non-UUID route id as not found without calling the API', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/admin/users/not-a-valid-uuid');

    expect(screen.getByText('User not found')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows loading skeleton while fetching and allows retrying transient errors', async () => {
    let attempt = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('/cinemas/')) {
          return Promise.resolve(jsonResponse({ success: false, code: 'CINEMA.NOT_FOUND' }, 404));
        }
        attempt += 1;
        if (attempt === 1) {
          return Promise.resolve(
            jsonResponse(
              { success: false, code: 'SERVICE_UNAVAILABLE', message: 'raw upstream error' },
              503,
            ),
          );
        }
        return Promise.resolve(jsonResponse({ success: true, data: staffUser }));
      }),
    );

    renderAt(`/admin/users/${USER_ID}`);

    expect(screen.getByRole('status', { name: 'Loading user details' })).toBeInTheDocument();
    expect(
      await screen.findByText('The service is temporarily unavailable. Please try again later.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Linh Nguyen' })).toBeInTheDocument();
    // Even if cinema lookup fails, cinemaId still renders safely.
    expect(screen.getByText(CINEMA_ID)).toBeInTheDocument();
  });
});
