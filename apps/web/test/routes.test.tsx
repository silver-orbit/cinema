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
  cinemaId: null,
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00Z',
};

const customerUser: SessionUser = {
  ...adminUser,
  id: 'u2',
  email: 'customer@example.com',
  fullName: 'Customer User',
  role: 'customer',
};

const staffUser: SessionUser = {
  ...adminUser,
  id: 'u3',
  email: 'staff@example.com',
  fullName: 'Staff User',
  role: 'staff',
};

function mockSeatTypesApi() {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: [
            {
              code: 'VIP',
              name: 'VIP seat',
              width: 2,
              maxOccupancy: 2,
              createdAt: '2026-01-01T00:00:00Z',
              updatedAt: '2026-01-01T00:00:00Z',
            },
          ],
          meta: {
            total: 1,
            page: 1,
            limit: 20,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    ),
  );
}

function renderAt(path: string, routeList: RouteObject[] = routes) {
  const router = createMemoryRouter(routeList, { initialEntries: [path] });
  return render(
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
  vi.unstubAllGlobals();
});

describe('routes', () => {
  it('lazy loads the home page in the public layout', async () => {
    renderAt('/');

    expect(await screen.findByRole('heading', { name: 'Now Showing' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'CVA' })).toHaveAttribute('href', '/');
    expect(screen.getByText(/CVA\. All rights reserved\./)).toBeInTheDocument();
  });

  it('renders the public cinema listing page at /cinemas even when signed in as staff', async () => {
    useSessionMock.mockReturnValue({
      user: { ...adminUser, role: 'staff' },
      status: 'authenticated',
    });
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            success: true,
            data: [],
            meta: {
              total: 0,
              page: 1,
              limit: 12,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
            message: 'OK',
            timestamp: '2026-12-17T00:00:00Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/cinemas');

    expect(await screen.findByRole('heading', { level: 1, name: 'Cinemas' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cinemas' })).toHaveAttribute('href', '/cinemas');
    expect(
      fetchMock.mock.calls.every(([url]) => String(url).startsWith('/api/v1/catalog/cinemas')),
    ).toBe(true);
    vi.unstubAllGlobals();
  });

  it('lazy loads the public cinema detail page at /cinemas/:slug even when signed in as staff', async () => {
    useSessionMock.mockReturnValue({
      user: { ...adminUser, role: 'staff' },
      status: 'authenticated',
    });
    const fetchMock = vi.fn().mockImplementation((input: string) => {
      const url = String(input);
      if (url.includes('/catalog/cinemas/cts-central')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: {
                id: '11111111-1111-1111-1111-111111111111',
                slug: 'cts-central',
                name: 'CTS Central',
                streetAddress: '720A Dien Bien Phu',
                ward: 'Ward 22',
                province: 'Ho Chi Minh City',
                phone: '028 3899 9999',
                rooms: [],
              },
              message: 'OK',
              timestamp: '2026-12-19T00:00:00Z',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            success: true,
            data: [],
            meta: { page: 1, limit: 100, total: 0, totalPages: 1 },
            message: 'OK',
            timestamp: '2026-12-19T00:00:00Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/cinemas/cts-central');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'CTS Central' }),
    ).toBeInTheDocument();
    expect(fetchMock.mock.calls.every(([url]) => String(url).startsWith('/api/v1/catalog/'))).toBe(
      true,
    );
    vi.unstubAllGlobals();
  });

  it.each(['/login', '/register'])(
    'renders the auth page at %s inside the public layout',
    async (path) => {
      renderAt(path);

      expect(await screen.findByRole('tab', { name: 'Sign in' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Sign up' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'CVA' })).toHaveAttribute('href', '/');
    },
  );

  it('renders the forgot-password page inside the public layout', async () => {
    renderAt('/forgot-password');

    expect(await screen.findByRole('heading', { name: 'Forgot password' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'CVA' })).toHaveAttribute('href', '/');
  });

  it('renders the verify-email page inside the public layout', async () => {
    renderAt('/verify-email?email=a@b.c');

    expect(await screen.findByRole('heading', { name: 'Verify your email' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'CVA' })).toHaveAttribute('href', '/');
  });

  it('lazy loads the movie detail page at /movies/:slug', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string) => {
        const url = String(input);
        if (url.includes('/catalog/movies/')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                success: true,
                data: {
                  id: 'm-1',
                  slug: 'stellar-odyssey',
                  title: 'Stellar Odyssey',
                  originalTitle: null,
                  synopsis: null,
                  posterUrl: null,
                  backdropUrl: null,
                  ageRating: 'T13',
                  durationMinutes: 120,
                  releaseDate: '2026-06-15',
                  genres: [],
                  isFeatured: false,
                  status: 'now_showing',
                  trailerUrl: null,
                  directorNames: [],
                  castNames: [],
                  formats: [],
                },
                message: 'OK',
                timestamp: 'x',
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: [],
              meta: { page: 1, limit: 100, total: 0, totalPages: 1 },
              message: 'OK',
              timestamp: 'x',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        );
      }),
    );
    renderAt('/movies/stellar-odyssey');

    expect(await screen.findByRole('heading', { name: 'Stellar Odyssey' })).toBeInTheDocument();
  });

  it('renders the forbidden page at /403', () => {
    renderAt('/403');

    expect(screen.getByRole('heading', { name: 'Access Denied' })).toBeInTheDocument();
  });

  it('blocks unauthenticated guests and non-customer roles from /account/orders without calling the API', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    // Unauthenticated guest -> redirected to /login
    const guest = renderAt('/account/orders');
    expect(await screen.findByRole('tab', { name: 'Sign in' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    guest.unmount();

    // Staff -> redirected to /403
    useSessionMock.mockReturnValue({ user: staffUser, status: 'authenticated' });
    renderAt('/account/orders');
    expect(await screen.findByRole('heading', { name: 'Access Denied' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lazy loads /account/orders for an authenticated customer inside AccountLayout', async () => {
    useSessionMock.mockReturnValue({ user: customerUser, status: 'authenticated' });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: [],
          meta: {
            total: 0,
            page: 1,
            limit: 20,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/account/orders');

    expect(await screen.findByRole('heading', { name: 'Booking history' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Bookings' })).toHaveAttribute(
      'href',
      '/account/orders',
    );
    expect(
      fetchMock.mock.calls.some(([url]) => String(url) === '/api/v1/me/orders?page=1&limit=20'),
    ).toBe(true);
  });

  it('lazy loads the public checkout page at /checkout/:orderId for guests without login redirect', async () => {
    const orderId = '4aade7a2-d45b-4a36-83df-f060bf1dbd5e';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              orderId,
              bookingCode: 'C8A3B4J5X2',
              status: 'pending',
              version: 1,
              expiresAt: new Date(Date.now() + 300_000).toISOString(),
              paymentExpiresAt: null,
              currency: 'VND',
              totalAmount: 150000,
              cancellationPolicy: {
                refundable: false,
                deadline: null,
                refundPercent: null,
                refundAmount: null,
              },
              screening: {
                showtimeId: 'fdb02719-bdc6-4855-b25c-71889da36724',
                cinemaName: 'CTS Demo Cinema',
                roomName: 'Room 1',
                movieTitle: 'Stellar Odyssey',
                startAt: '2026-12-20T12:00:00.000Z',
              },
              items: [
                {
                  kind: 'seat',
                  seatId: 'c4651616-c596-427b-8837-623f9a476002',
                  label: 'A1',
                  seatTypeCode: 'STANDARD',
                  maxOccupancy: 1,
                  quantity: 1,
                  unitAmount: 150000,
                  lineAmount: 150000,
                },
              ],
            },
            message: 'OK',
            timestamp: '2026-12-20T00:00:00Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );

    renderAt(`/checkout/${orderId}`);

    expect(await screen.findByRole('heading', { name: 'Review your bill' })).toBeInTheDocument();
    expect(screen.getByText('C8A3B4J5X2')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'CVA' })).toHaveAttribute('href', '/');
  });

  it('lazy loads the guest booking lookup page at /tickets without login redirect', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            success: false,
            code: 'UNAUTHORIZED',
            message: 'Lookup session required',
          }),
          { status: 401, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );

    renderAt('/tickets');

    expect(
      await screen.findByRole('heading', { name: 'Find your guest bookings' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /My Tickets/i })).toHaveAttribute('href', '/tickets');
  });

  it('lazy loads the movies page at /movies', async () => {
    renderAt('/movies');

    expect(await screen.findByRole('heading', { name: 'Movies' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Search movies' })).toBeInTheDocument();
  });

  it('lazy loads the showtimes page at /showtimes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            success: true,
            data: [],
            meta: { page: 1, limit: 100, total: 0, totalPages: 1 },
            message: 'OK',
            timestamp: '2026-06-15T00:00:00Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );
    renderAt('/showtimes');

    expect(await screen.findByRole('heading', { name: 'Showtimes' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Show dates' })).toBeInTheDocument();
  });

  it('lazy loads the concessions step at /showtimes/:id/concessions for a guest', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            success: false,
            code: 'SHOWTIME.NOT_FOUND',
            message: 'Not found',
          }),
          { status: 404, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );
    renderAt('/showtimes/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/concessions');

    expect(
      await screen.findByRole('heading', { name: 'Select your seats first' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Select seats' })).toBeInTheDocument();
  });

  it('lazy loads the seat selection page at /showtimes/:id/seats for a guest', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            success: false,
            code: 'SHOWTIME.NOT_FOUND',
            message: 'Not found',
          }),
          { status: 404, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );
    renderAt('/showtimes/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/seats');

    expect(
      await screen.findByRole('heading', { name: 'This showtime is not available' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse showtimes' })).toBeInTheDocument();
  });

  it('lazy loads the admin showtimes page at /admin/showtimes', async () => {
    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            success: true,
            data: [],
            meta: { page: 1, limit: 100, total: 0, totalPages: 1 },
            message: 'OK',
            timestamp: '2026-12-19T00:00:00Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );
    renderAt('/admin/showtimes');

    expect(await screen.findByRole('heading', { name: 'Showtimes' })).toBeInTheDocument();
    expect(screen.getByLabelText('From')).toBeInTheDocument();
  });

  it('lazy loads the screening detail page at /admin/showtimes/:id', async () => {
    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
    const id = '11111111-1111-4111-8111-111111111111';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string | URL | Request) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const body = url.endsWith('/prices')
          ? { showtimeId: id, currency: 'VND', prices: [] }
          : {
              id,
              cinemaId: 'c1',
              roomId: 'r1',
              layoutId: 'l1',
              movieId: 'm1',
              movieVersionId: 'v1',
              status: 'draft',
              phase: 'draft',
              showDate: '2026-12-20',
              startAt: '2026-12-20T19:30:00+07:00',
              prerollMinutes: 10,
              durationMinutes: 140,
              endAt: '2026-12-20T22:00:00+07:00',
              blockedUntil: '2026-12-20T22:15:00+07:00',
              salesOpenAt: null,
              salesCloseAt: '2026-12-20T19:30:00+07:00',
              isOnSale: false,
              publishedAt: null,
              cancelledAt: null,
              cancelReason: null,
              cancelNote: null,
              createdAt: '2026-12-01T00:00:00Z',
              updatedAt: '2026-12-01T00:00:00Z',
              cinema: { id: 'c1', name: 'Rap Demo' },
              room: { id: 'r1', name: 'Hall 1' },
              movie: {
                id: 'm1',
                title: 'Stellar Odyssey',
                slug: 'stellar-odyssey',
                posterUrl: null,
              },
              version: {
                id: 'v1',
                dimension: '2D',
                experience: 'IMAX',
                audioLanguageCode: 'en',
                subtitleLanguageCode: 'vi',
              },
              layoutVersion: 3,
            };
        return Promise.resolve(
          new Response(JSON.stringify({ success: true, data: body, message: 'OK' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        );
      }),
    );
    renderAt(`/admin/showtimes/${id}`);

    expect(await screen.findByRole('heading', { name: 'Stellar Odyssey' })).toBeInTheDocument();
  });

  it.each([
    ['/admin/pricing', 'Pricing'],
    ['/admin/pricing/new', 'New price list'],
  ])('lazy loads the pricing page at %s for an admin', async (path, heading) => {
    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            success: true,
            data: [],
            meta: { page: 1, limit: 100, total: 0, totalPages: 1 },
            message: 'OK',
            timestamp: '2026-12-19T00:00:00Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );
    renderAt(path);

    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
  });

  it.each([
    ['/admin/orders', 'Orders'],
    ['/admin/reports', 'Reports'],
  ])('lazy loads %s for an admin', async (path, heading) => {
    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            success: true,
            data: [],
            meta: { page: 1, limit: 100, total: 0, totalPages: 1 },
            message: 'OK',
            timestamp: '2026-12-19T00:00:00Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );
    renderAt(path);

    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
  });

  it('lazy loads the order detail page for a manager', async () => {
    useSessionMock.mockReturnValue({
      user: { ...adminUser, role: 'manager', cinemaId: 'c0000000-0000-4000-8000-000000000001' },
      status: 'authenticated',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              orderId: '0d000000-0000-4000-8000-000000000001',
              bookingCode: 'BK12345678',
              status: 'paid',
              customerName: 'Nguyen Van An',
              customerEmailMasked: 'n***@gmail.com',
              isGuest: false,
              cinemaId: 'c0000000-0000-4000-8000-000000000001',
              cinemaName: 'CTS Nguyen Hue',
              roomName: 'Room 1',
              movieTitle: 'Stellar Odyssey',
              startAt: '2026-12-26T13:00:00.000Z',
              seatCount: 1,
              concessionCount: 0,
              totalAmount: 120000,
              createdAt: '2026-12-24T02:50:00.000Z',
              paidAt: '2026-12-24T02:54:00.000Z',
              items: [],
              tickets: [],
              concessionsCollectedAt: null,
              concessionsCollectedBy: null,
              cancelledAt: null,
              refunds: [],
              timeline: [],
            },
            message: 'OK',
            timestamp: '2026-12-26T00:00:00Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );
    renderAt('/admin/orders/0d000000-0000-4000-8000-000000000001');

    expect(await screen.findByRole('heading', { name: /Order BK/ })).toBeInTheDocument();
  });

  it.each(['staff', 'customer'] as const)(
    'redirects %s opening /admin/orders, /admin/orders/:id or /admin/reports to /403',
    async (role) => {
      useSessionMock.mockReturnValue({
        user: { ...adminUser, role, cinemaId: 'c0000000-0000-4000-8000-000000000001' },
        status: 'authenticated',
      });
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      for (const path of [
        '/admin/orders',
        '/admin/orders/0d000000-0000-4000-8000-000000000001',
        '/admin/reports',
      ]) {
        const view = renderAt(path);
        expect(await screen.findByRole('heading', { name: 'Access Denied' })).toBeInTheDocument();
        view.unmount();
      }
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('shows Orders and Reports in the admin overview for manager/admin but not staff', async () => {
    useSessionMock.mockReturnValue({ user: staffUser, status: 'authenticated' });
    const staff = renderAt('/admin');
    expect(await screen.findByRole('heading', { name: 'Administration' })).toBeInTheDocument();
    expect(
      screen.queryAllByRole('link').some((a) => a.getAttribute('href') === '/admin/orders'),
    ).toBe(false);
    expect(
      screen.queryAllByRole('link').some((a) => a.getAttribute('href') === '/admin/reports'),
    ).toBe(false);
    staff.unmount();

    useSessionMock.mockReturnValue({
      user: { ...adminUser, role: 'manager', cinemaId: 'c0000000-0000-4000-8000-000000000001' },
      status: 'authenticated',
    });
    renderAt('/admin');
    await screen.findByRole('heading', { name: 'Administration' });
    for (const href of ['/admin/orders', '/admin/reports']) {
      expect(screen.getAllByRole('link').some((a) => a.getAttribute('href') === href)).toBe(true);
    }
  });

  it.each(['staff', 'manager', 'customer'] as const)(
    'redirects %s opening /admin/pricing directly to /403',
    async (role) => {
      useSessionMock.mockReturnValue({
        user: { ...adminUser, role },
        status: 'authenticated',
      });
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      const first = renderAt('/admin/pricing');
      expect(await screen.findByRole('heading', { name: 'Access Denied' })).toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalled();
      first.unmount();

      renderAt('/admin/pricing/new');
      expect(await screen.findByRole('heading', { name: 'Access Denied' })).toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['/admin', 'Administration'],
    ['/staff', 'Staff workspace'],
  ])('renders the layout at %s for an admin', async (path, heading) => {
    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
    renderAt(path);

    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
  });

  it('lists permitted modules on the admin overview for staff', async () => {
    useSessionMock.mockReturnValue({ user: staffUser, status: 'authenticated' });
    renderAt('/admin');

    expect(await screen.findByRole('heading', { name: 'Administration' })).toBeInTheDocument();
    const moduleLinks = screen.getAllByRole('link', { name: /Seat types/ });
    expect(moduleLinks.some((a) => a.getAttribute('href') === '/admin/seat-types')).toBe(true);
  });

  it.each([
    '/admin',
    '/admin/seat-types',
    '/admin/users',
    '/admin/users/new',
    '/admin/movies',
    '/admin/movies/new',
    '/admin/movies/11111111-1111-4111-8111-111111111111',
    '/admin/movies/11111111-1111-4111-8111-111111111111/versions',
    '/admin/cinemas',
    '/admin/cinemas/11111111-1111-4111-8111-111111111111',
    '/admin/cinemas/11111111-1111-4111-8111-111111111111/concessions',
    '/admin/cinemas/11111111-1111-4111-8111-111111111111/rooms',
    '/admin/concessions',
    '/admin/showtimes',
    '/admin/showtimes/11111111-1111-4111-8111-111111111111',
    '/admin/pricing',
    '/admin/pricing/new',
    '/admin/pricing/11111111-1111-4111-8111-111111111111',
    '/admin/rooms/r1/layout',
    '/staff',
    '/staff/counter',
    '/staff/check-in',
    '/staff/showtimes',
    '/staff/showtimes/33333333-3333-4333-8333-333333333333/attendance',
  ])('redirects a customer at %s to /403', async (path) => {
    useSessionMock.mockReturnValue({ user: customerUser, status: 'authenticated' });
    renderAt(path);

    expect(await screen.findByRole('heading', { name: 'Access Denied' })).toBeInTheDocument();
  });

  it.each(['staff', 'manager', 'admin'] as const)(
    'lets %s open the staff workspace pages',
    async (role) => {
      useSessionMock.mockReturnValue({
        user: { ...adminUser, role, cinemaId: '11111111-1111-4111-8111-111111111111' },
        status: 'authenticated',
      });
      renderAt('/staff');
      expect(await screen.findByRole('heading', { name: 'Staff workspace' })).toBeInTheDocument();
      for (const link of screen.getAllByRole('link', { name: 'Counter' })) {
        expect(link).toHaveAttribute('href', '/staff/counter');
      }
      expect(screen.getAllByRole('link', { name: 'Check-in' }).length).toBeGreaterThan(0);
      expect(screen.getAllByRole('link', { name: 'Attendance' }).length).toBeGreaterThan(0);
    },
  );

  it('renders the attendance page, not the showtime picker, at /staff/showtimes/:id/attendance', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => new Promise(() => {})),
    );
    useSessionMock.mockReturnValue({
      user: { ...staffUser, cinemaId: '11111111-1111-4111-8111-111111111111' },
      status: 'authenticated',
    });
    renderAt('/staff/showtimes/33333333-3333-4333-8333-333333333333/attendance');
    expect(
      await screen.findByRole('heading', { name: 'Screening attendance' }),
    ).toBeInTheDocument();
  });

  it('lets staff open the counter page directly', async () => {
    useSessionMock.mockReturnValue({
      user: { ...staffUser, cinemaId: '11111111-1111-4111-8111-111111111111' },
      status: 'authenticated',
    });
    renderAt('/staff/counter');
    expect(await screen.findByRole('heading', { name: 'Counter' })).toBeInTheDocument();
  });

  it('renders the ticket check-in page at /staff/check-in for staff', async () => {
    useSessionMock.mockReturnValue({
      user: { ...staffUser, cinemaId: '11111111-1111-4111-8111-111111111111' },
      status: 'authenticated',
    });
    renderAt('/staff/check-in');
    expect(
      await screen.findByRole('heading', { name: 'Ticket check-in' }, { timeout: 3000 }),
    ).toBeInTheDocument();
  });

  it.each(['staff', 'manager'] as const)(
    'redirects %s navigating directly to /admin/movies/new to /403',
    async (role) => {
      useSessionMock.mockReturnValue({
        user: { ...adminUser, role },
        status: 'authenticated',
      });
      renderAt('/admin/movies/new');

      expect(await screen.findByRole('heading', { name: 'Access Denied' })).toBeInTheDocument();
    },
  );

  it('allows an admin to open /admin/movies/new directly', async () => {
    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
    renderAt('/admin/movies/new');

    expect(await screen.findByRole('heading', { name: 'New movie' })).toBeInTheDocument();
  });

  it('allows staff to open /admin/cinemas/:id/concessions in read-only mode', async () => {
    const cinemaId = '11111111-1111-4111-8111-111111111111';
    useSessionMock.mockReturnValue({ user: staffUser, status: 'authenticated' });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.endsWith(`/api/v1/admin/cinemas/${cinemaId}`)) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                success: true,
                data: {
                  id: cinemaId,
                  name: 'CTS Demo',
                  slug: 'cts-demo',
                  streetAddress: '1 Demo',
                  ward: 'Ward 1',
                  province: 'Ho Chi Minh City',
                  phone: null,
                  status: 'active',
                  createdAt: '2026-12-01T00:00:00Z',
                  updatedAt: '2026-12-01T00:00:00Z',
                },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: [],
              meta: {
                page: 1,
                limit: 20,
                total: 0,
                totalPages: 1,
                hasNextPage: false,
                hasPreviousPage: false,
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        );
      }),
    );

    renderAt(`/admin/cinemas/${cinemaId}/concessions`);

    expect(
      await screen.findByRole('heading', { name: 'CTS Demo · Concessions' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add offering' })).not.toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it.each(['staff', 'manager'] as const)(
    'redirects %s navigating directly to /admin/users/new to /403',
    async (role) => {
      useSessionMock.mockReturnValue({
        user: { ...adminUser, role },
        status: 'authenticated',
      });
      renderAt('/admin/users/new');

      expect(await screen.findByRole('heading', { name: 'Access Denied' })).toBeInTheDocument();
    },
  );

  it('allows an admin to open /admin/users/new directly', async () => {
    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            success: true,
            data: [],
            meta: {
              page: 1,
              limit: 6,
              total: 0,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
            message: 'OK',
            timestamp: '2026-12-19T00:00:00.000Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );
    renderAt('/admin/users/new');

    expect(await screen.findByRole('heading', { name: 'New employee' })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('lets staff read seat types without manage actions', async () => {
    useSessionMock.mockReturnValue({ user: staffUser, status: 'authenticated' });
    mockSeatTypesApi();
    renderAt('/admin/seat-types');

    expect(await screen.findByText('VIP', {})).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New seat type' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit VIP seat' })).not.toBeInTheDocument();
  });

  it('shows manage actions on seat types for an admin', async () => {
    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
    mockSeatTypesApi();
    renderAt('/admin/seat-types');

    expect(await screen.findByText('VIP', {})).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New seat type' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit VIP seat' })).toBeInTheDocument();
  });

  it('renders /admin/users directly for an admin', async () => {
    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: [],
          meta: {
            total: 0,
            page: 1,
            limit: 20,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
          message: 'OK',
          timestamp: '2026-12-17T10:00:00.000Z',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/admin/users');

    expect(await screen.findByRole('heading', { name: 'Users' })).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          (init?.method ?? 'GET') === 'GET' &&
          new URL(url, 'http://localhost').pathname === '/api/v1/admin/users',
      ),
    ).toBe(true);
  });

  it('renders /admin/audit-logs directly for an admin', async () => {
    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: [],
          meta: {
            total: 0,
            page: 1,
            limit: 20,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
          message: 'OK',
          timestamp: '2026-12-17T10:00:00.000Z',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/admin/audit-logs');

    expect(await screen.findByRole('heading', { name: 'Audit logs' })).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          (init?.method ?? 'GET') === 'GET' &&
          new URL(url, 'http://localhost').pathname === '/api/v1/admin/audit-logs',
      ),
    ).toBe(true);
  });

  it('renders /admin/users/:id directly for an admin (valid user and missing user)', async () => {
    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
    const userId = '11111111-1111-4111-8111-111111111111';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              id: userId,
              email: 'ada@example.com',
              fullName: 'Ada Lovelace',
              phone: '0901234567',
              dateOfBirth: '1995-08-20',
              role: 'customer',
              cinemaId: null,
              status: 'active',
              emailVerified: true,
              hasPassword: true,
              providers: ['password'],
              createdAt: '2026-12-10T08:00:00.000Z',
              updatedAt: '2026-12-11T09:00:00.000Z',
            },
            message: 'OK',
            timestamp: '2026-12-17T10:00:00.000Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );

    const { unmount } = renderAt(`/admin/users/${userId}`);
    expect(await screen.findByRole('heading', { name: 'Ada Lovelace' })).toBeInTheDocument();
    unmount();

    const missingId = '22222222-2222-4222-8222-222222222222';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            success: false,
            code: 'USER.NOT_FOUND',
            message: 'User not found',
          }),
          { status: 404, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );

    renderAt(`/admin/users/${missingId}`);
    expect(await screen.findByText('User not found', {})).toBeInTheDocument();
  });

  it.each([
    ['staff', '/admin/users'],
    ['manager', '/admin/users'],
    ['customer', '/admin/users'],
    ['staff', '/admin/users/11111111-1111-4111-8111-111111111111'],
    ['manager', '/admin/users/11111111-1111-4111-8111-111111111111'],
    ['customer', '/admin/users/11111111-1111-4111-8111-111111111111'],
  ] as const)('redirects %s opening %s directly to /403', async (role, path) => {
    useSessionMock.mockReturnValue({
      user: { ...adminUser, role },
      status: 'authenticated',
    });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderAt(path);

    expect(await screen.findByRole('heading', { name: 'Access Denied' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows Users on admin overview for admin and hides it for staff', async () => {
    useSessionMock.mockReturnValue({ user: staffUser, status: 'authenticated' });
    const { unmount } = renderAt('/admin');
    expect(await screen.findByRole('heading', { name: 'Administration' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Users/ })).not.toBeInTheDocument();
    unmount();

    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
    renderAt('/admin');
    expect(await screen.findByRole('heading', { name: 'Administration' })).toBeInTheDocument();
    const userLinks = screen.getAllByRole('link', { name: /Users/ });
    expect(userLinks.some((a) => a.getAttribute('href') === '/admin/users')).toBe(true);
  });

  it.each(['staff', 'manager', 'customer'] as const)(
    'redirects %s opening /admin/audit-logs directly to /403',
    async (role) => {
      useSessionMock.mockReturnValue({
        user: { ...adminUser, role },
        status: 'authenticated',
      });
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      renderAt('/admin/audit-logs');

      expect(await screen.findByRole('heading', { name: 'Access Denied' })).toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('hides Audit logs from admin overview for staff and shows it for admin', async () => {
    useSessionMock.mockReturnValue({ user: staffUser, status: 'authenticated' });
    const { unmount } = renderAt('/admin');
    expect(await screen.findByRole('heading', { name: 'Administration' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Audit logs/ })).not.toBeInTheDocument();
    unmount();

    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
    renderAt('/admin');
    expect(await screen.findByRole('heading', { name: 'Administration' })).toBeInTheDocument();
    const auditLinks = screen.getAllByRole('link', { name: /Audit logs/ });
    expect(auditLinks.some((a) => a.getAttribute('href') === '/admin/audit-logs')).toBe(true);
  });

  it.each(['/account', '/account/security'])(
    'shows the account skeleton below the header while session is loading at %s',
    async (path) => {
      useSessionMock.mockReturnValue({ user: null, status: 'loading' });

      renderAt(path);

      const status = await screen.findByRole('status', { name: 'Loading account' });
      expect(status).toHaveAttribute('aria-busy', 'true');
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'CVA' })).toBeInTheDocument();
    },
  );

  it.each([
    '/admin',
    '/admin/audit-logs',
    '/admin/users',
    '/admin/users/11111111-1111-4111-8111-111111111111',
    '/staff',
    '/staff/counter',
    '/staff/check-in',
    '/staff/showtimes',
    '/staff/showtimes/33333333-3333-4333-8333-333333333333/attendance',
    '/account',
    '/account/security',
  ])('redirects %s to login when unauthenticated', async (path) => {
    renderAt(path);

    expect(await screen.findByRole('tab', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('renders the account layout with Profile and Security nav links for a customer', async () => {
    useSessionMock.mockReturnValue({ user: customerUser, status: 'authenticated' });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ success: true, data: customerUser }), {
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

  it('renders the account security page inside the account layout for a customer', async () => {
    useSessionMock.mockReturnValue({ user: customerUser, status: 'authenticated' });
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
          new Response(JSON.stringify({ success: true, data: customerUser }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        );
      }),
    );

    renderAt('/account/security');

    expect(await screen.findByRole('heading', { name: 'Password' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Email' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Devices' })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it.each([
    ['staff', '/account'],
    ['staff', '/account/security'],
    ['manager', '/account'],
    ['manager', '/account/security'],
    ['admin', '/account'],
    ['admin', '/account/security'],
  ] as const)('redirects %s navigating directly to %s to /403', async (role, path) => {
    useSessionMock.mockReturnValue({
      user: { ...adminUser, role },
      status: 'authenticated',
    });

    renderAt(path);

    expect(await screen.findByRole('heading', { name: 'Access Denied' })).toBeInTheDocument();
  });

  it('renders the not found page with the header for unknown paths', () => {
    renderAt('/nope/deeper');

    expect(screen.getByRole('heading', { name: 'Page Not Found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'CVA' })).toHaveAttribute('href', '/');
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
