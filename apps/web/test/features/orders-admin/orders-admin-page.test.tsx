import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminOrderPage, AdminOrderRowDto } from '@/api/generated/model';
import { useSession, type SessionUser } from '@/features/auth/session';
import { ORDERS_PAGE_SIZE } from '@/features/orders-admin/orders.search';
import { OrdersAdminPage } from '@/features/orders-admin/orders-admin-page';
import { renderWithProviders } from '../../render';
import {
  adminUser,
  jsonResponse,
  managerUser,
  page,
} from '../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const useSessionMock = vi.mocked(useSession);

const CINEMA_A = { id: 'c0000000-0000-4000-8000-000000000001', name: 'CTS Nguyen Hue' };
const CINEMA_B = { id: 'c0000000-0000-4000-8000-000000000002', name: 'CTS Landmark' };
const manager: SessionUser = { ...managerUser, cinemaId: CINEMA_A.id };

const SAMPLE_ORDERS: AdminOrderRowDto[] = [
  {
    orderId: '2f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e21',
    bookingCode: 'K7M2P9XQ4T',
    status: 'paid',
    customerName: 'Nguyễn Văn An',
    customerEmailMasked: 'n***@gmail.com',
    isGuest: true,
    cinemaId: CINEMA_A.id,
    cinemaName: CINEMA_A.name,
    movieTitle: 'Stellar Odyssey',
    startAt: '2026-12-26T13:00:00.000Z',
    seatCount: 2,
    concessionCount: 1,
    totalAmount: 230000,
    createdAt: '2026-12-24T02:50:00.000Z',
    paidAt: '2026-12-24T02:54:00.000Z',
  },
  {
    orderId: '3f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e22',
    bookingCode: 'B8N3Q4YR5U',
    status: 'cancelled',
    customerName: 'Binh Tran',
    customerEmailMasked: 'b***@example.com',
    isGuest: false,
    cinemaId: CINEMA_B.id,
    cinemaName: CINEMA_B.name,
    movieTitle: 'Midnight Circuit',
    startAt: '2026-12-27T11:00:00.000Z',
    seatCount: 1,
    concessionCount: 0,
    totalAmount: 110000,
    createdAt: '2026-12-24T01:10:00.000Z',
    paidAt: '2026-12-24T01:15:00.000Z',
  },
];

function ordersPageResponse(rows: AdminOrderRowDto[], currentPage = 1): AdminOrderPage {
  return {
    success: true,
    data: rows,
    meta: {
      total: rows.length,
      page: currentPage,
      limit: ORDERS_PAGE_SIZE,
      totalPages: Math.max(1, Math.ceil(rows.length / ORDERS_PAGE_SIZE)),
      hasNextPage: false,
      hasPreviousPage: currentPage > 1,
    },
    message: 'OK',
    timestamp: '2026-12-26T12:00:00.000Z',
  };
}

type OrdersHandler = (url: URL) => Response | Promise<Response>;

function stubOrdersFetch(ordersHandler?: OrdersHandler) {
  return vi.fn(async (input: string | URL | Request) => {
    const raw =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(raw, 'http://localhost');

    if (url.pathname === '/api/v1/admin/cinemas') {
      return page(
        [CINEMA_A, CINEMA_B].map((c) => ({
          id: c.id,
          name: c.name,
          slug: c.name.toLowerCase().replaceAll(' ', '-'),
          status: 'active',
        })),
      );
    }

    if (url.pathname === '/api/v1/admin/orders') {
      if (url.searchParams.has('q') && url.searchParams.get('q') === '') {
        return jsonResponse(
          { success: false, code: 'VALIDATION_ERROR', message: 'Invalid q' },
          400,
        );
      }
      if (ordersHandler) return ordersHandler(url);
      return jsonResponse(ordersPageResponse(SAMPLE_ORDERS));
    }

    return jsonResponse({ success: false, code: 'NOT_FOUND', message: 'Not found' }, 404);
  });
}

beforeEach(() => {
  useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('OrdersAdminPage', () => {
  it('renders orders table and cinema filter for admin without sending empty q', async () => {
    const fetchSpy = stubOrdersFetch();
    vi.stubGlobal('fetch', fetchSpy);

    renderWithProviders(<OrdersAdminPage />, { path: '/admin/orders' });
    expect(await screen.findByRole('heading', { name: 'Orders' })).toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'Orders' })).toBeInTheDocument();
    expect(await screen.findByText('K7M2P9XQ4T')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Cinema' })).toBeInTheDocument();

    const ordersCall = fetchSpy.mock.calls.find(([u]) =>
      String(u).includes('/api/v1/admin/orders'),
    );
    expect(ordersCall).toBeDefined();
    const params = new URL(String(ordersCall![0]), 'http://localhost').searchParams;
    expect(params.get('sort')).toBe('createdAt:desc');
    expect(params.has('q')).toBe(false);
  });

  it('hides the cinema filter for a manager and ignores URL cinemaId', async () => {
    useSessionMock.mockReturnValue({ user: manager, status: 'authenticated' });
    const fetchSpy = stubOrdersFetch();
    vi.stubGlobal('fetch', fetchSpy);

    renderWithProviders(<OrdersAdminPage />, {
      path: `/admin/orders?cinemaId=${CINEMA_B.id}`,
    });

    expect(await screen.findByRole('table', { name: 'Orders' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Cinema' })).not.toBeInTheDocument();
    await waitFor(() => {
      const ordersCall = fetchSpy.mock.calls.find(([u]) =>
        String(u).includes('/api/v1/admin/orders'),
      );
      expect(ordersCall).toBeDefined();
      const params = new URL(String(ordersCall![0]), 'http://localhost').searchParams;
      expect(params.has('cinemaId')).toBe(false);
    });
  });

  it('keeps the customer/code search keyword in state, never puts it in the URL, and omits empty q', async () => {
    const fetchSpy = stubOrdersFetch();
    vi.stubGlobal('fetch', fetchSpy);

    const { router } = renderWithProviders(<OrdersAdminPage />, { path: '/admin/orders' });
    const search = await screen.findByRole('searchbox', { name: 'Booking code or customer' });
    fireEvent.change(search, { target: { value: 'An Nguyen' } });

    await waitFor(() => {
      const orderUrls = fetchSpy.mock.calls
        .map(([u]) => String(u))
        .filter((u) => u.includes('/api/v1/admin/orders'));
      expect(
        orderUrls.some((u) => new URL(u, 'http://localhost').searchParams.get('q') === 'An Nguyen'),
      ).toBe(true);
    });
    expect(router.state.location.search).not.toContain('q=');
    expect(router.state.location.search).not.toContain('An');

    // Clearing to whitespace must omit `q` rather than sending an empty string.
    fireEvent.change(search, { target: { value: '   ' } });
    await waitFor(() => {
      const lastOrderUrl = fetchSpy.mock.calls
        .map(([u]) => String(u))
        .filter((u) => u.includes('/api/v1/admin/orders'))
        .at(-1);
      expect(lastOrderUrl).toBeDefined();
      expect(new URL(lastOrderUrl!, 'http://localhost').searchParams.has('q')).toBe(false);
    });
  });

  it('blocks date ranges over 31 days before calling the orders API', async () => {
    const fetchSpy = stubOrdersFetch();
    vi.stubGlobal('fetch', fetchSpy);

    renderWithProviders(<OrdersAdminPage />, {
      path: '/admin/orders?from=2026-11-01&to=2026-12-05',
    });

    expect(await screen.findByText('Date range is limited to 31 days.')).toBeInTheDocument();
    expect(screen.getByText('Invalid date range')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(fetchSpy.mock.calls.some(([u]) => String(u).includes('/api/v1/admin/orders'))).toBe(
      false,
    );
  });

  it('shows empty state when no orders match the date range', async () => {
    vi.stubGlobal(
      'fetch',
      stubOrdersFetch(() => jsonResponse(ordersPageResponse([]))),
    );

    renderWithProviders(<OrdersAdminPage />, {
      path: '/admin/orders?from=2020-01-01&to=2020-01-05',
    });

    expect(await screen.findByText('No orders in this period')).toBeInTheDocument();
  });

  it('shows an error state when the orders API fails and recovers on Try again', async () => {
    let failedOnce = false;
    vi.stubGlobal(
      'fetch',
      stubOrdersFetch(() => {
        if (!failedOnce) {
          failedOnce = true;
          return jsonResponse(
            { success: false, code: 'INTERNAL_ERROR', message: 'Orders service unavailable' },
            500,
          );
        }
        return jsonResponse(ordersPageResponse(SAMPLE_ORDERS));
      }),
    );

    renderWithProviders(<OrdersAdminPage />, { path: '/admin/orders' });

    const retryButton = await screen.findByRole('button', { name: 'Try again' });
    fireEvent.click(retryButton);

    expect(await screen.findByText('K7M2P9XQ4T')).toBeInTheDocument();
  });
});
