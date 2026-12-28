import type { BookingDetail, BookingSummary } from '@repo/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import QRCode from 'qrcode';
import {
  createMemoryRouter,
  MemoryRouter,
  Route,
  RouterProvider,
  Routes,
  useLocation,
} from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountOrderDetailPage } from '@/features/account/account-order-detail-page';
import { AccountOrdersPage } from '@/features/account/account-orders-page';
import { customerOrdersKeys } from '@/features/account/customer-orders.api';
import { useSession, type SessionUser } from '@/features/auth/session';
import { createTestQueryClient } from '../../render';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('qrcode', () => ({
  default: {
    toDataURL: vi.fn(),
  },
}));

const useSessionMock = vi.mocked(useSession);

const customerA: SessionUser = {
  id: 'user-a',
  email: 'alice@example.com',
  fullName: 'Alice Customer',
  phone: null,
  dateOfBirth: null,
  role: 'customer',
  cinemaId: null,
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00Z',
};

const customerB: SessionUser = {
  ...customerA,
  id: 'user-b',
  email: 'bob@example.com',
  fullName: 'Bob Customer',
};

const ORDER_PAID_ID = 'e9a25399-ca49-4b36-aebd-74aebcb21181';
const ORDER_PENDING_ID = 'b1c2d3e4-5678-4abc-9def-1234567890ab';
const ORDER_PAGE2_ID = 'c1d2e3f4-5678-4abc-9def-1234567890cd';
const ORDER_OTHER_ID = 'd1e2f3a4-5678-4abc-9def-1234567890ef';

const summaryPaid: BookingSummary = {
  orderId: ORDER_PAID_ID,
  bookingCode: '7KDM3RXN8T',
  version: 3,
  status: 'paid',
  totalAmount: 12_500_000, // Reads legacy orders above 10M VND snapshot cleanly
  expiresAt: '2026-12-21T12:08:00.000Z',
  createdAt: '2026-12-21T12:00:00.000Z',
  currency: 'VND',
  screening: {
    showtimeId: 'a20435f4-eb07-46b5-9a62-1e792a45eb3e',
    cinemaName: 'Cinema A',
    roomName: 'Room 1',
    movieTitle: 'Example Movie',
    startAt: '2026-12-21T13:00:00.000Z',
  },
};

// Same createdAt timestamp as summaryPaid to verify stable rendering of tied timestamps
const summarySameTimestamp: BookingSummary = {
  orderId: ORDER_PENDING_ID,
  bookingCode: '9PQRS2TUVW',
  version: 1,
  status: 'pending',
  totalAmount: 80000,
  expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
  createdAt: '2026-12-21T12:00:00.000Z',
  currency: 'VND',
  screening: {
    showtimeId: 'c20435f4-eb07-46b5-9a62-1e792a45eb3e',
    cinemaName: 'Cinema B',
    roomName: 'Room 2',
    movieTitle: 'Open Reservation Film',
    startAt: '2026-12-22T14:00:00.000Z',
  },
};

const summaryPage2: BookingSummary = {
  orderId: ORDER_PAGE2_ID,
  bookingCode: '3WXYZ4ABCD',
  version: 2,
  status: 'cancelled',
  totalAmount: 150000,
  expiresAt: '2026-12-18T12:08:00.000Z',
  createdAt: '2026-12-18T12:00:00.000Z',
  currency: 'VND',
  screening: {
    showtimeId: 'd20435f4-eb07-46b5-9a62-1e792a45eb3e',
    cinemaName: 'Cinema C',
    roomName: 'Hall 5',
    movieTitle: 'Page Two Feature',
    startAt: '2026-12-18T19:00:00.000Z',
  },
};

const detailPaidWithConcession: BookingDetail = {
  ...summaryPaid,
  paymentExpiresAt: '2026-12-21T12:07:00.000Z',
  paidAt: '2026-12-21T12:06:30.000Z',
  ticketsIssuedAt: '2026-12-21T12:06:31.000Z',
  availableActions: ['view_tickets', 'resend_tickets'],
  cancellation: {
    allowed: false,
    reason: 'deadline_passed',
    deadline: null,
    refundPercent: null,
    refundAmount: null,
  },
  refunds: [],
  items: [
    {
      kind: 'seat',
      seatId: '1138733c-1dd2-4750-8167-2399c0e07087',
      label: 'A1',
      unitAmount: 80000,
      lineAmount: 80000,
      quantity: 1,
      seatTypeCode: 'STANDARD',
      maxOccupancy: 1,
    },
    {
      kind: 'seat',
      seatId: '6294e99e-5174-40cf-868b-84d81ebe1b33',
      label: 'D5',
      unitAmount: 150000,
      lineAmount: 150000,
      quantity: 1,
      seatTypeCode: 'COUPLE',
      maxOccupancy: 2,
    },
    {
      kind: 'concession',
      concessionId: '33333333-3333-4333-8333-333333333333',
      label: 'Promo Popcorn',
      unitAmount: 0,
      lineAmount: 0,
      quantity: 1,
    },
  ],
  tickets: [
    {
      ticketId: '68d3804b-dbcc-4383-84b7-b383c2689e85',
      seatLabel: 'A1',
      seatTypeCode: 'STANDARD',
      maxOccupancy: 1,
      status: 'issued',
      ticketCode: 'ABCDEFGHJKLMNPQR',
      qrPayload: 'ABCDEFGHJKLMNPQR',
      issuedAt: '2026-12-21T12:06:31.000Z',
    },
    {
      ticketId: '68d3804b-dbcc-4383-84b7-b383c2689e86',
      seatLabel: 'D5',
      seatTypeCode: 'COUPLE',
      maxOccupancy: 2,
      status: 'issued',
      ticketCode: '7KDMP3RXN8TVW2HF',
      qrPayload: '7KDMP3RXN8TVW2HF',
      issuedAt: '2026-12-21T12:06:31.000Z',
    },
  ],
};

const detailPendingOpen: BookingDetail = {
  ...summarySameTimestamp,
  paymentExpiresAt: null,
  paidAt: null,
  ticketsIssuedAt: null,
  availableActions: [],
  cancellation: {
    allowed: false,
    reason: 'not_paid',
    deadline: null,
    refundPercent: null,
    refundAmount: null,
  },
  refunds: [],
  items: [
    {
      kind: 'seat',
      seatId: '1138733c-1dd2-4750-8167-2399c0e07087',
      label: 'A1',
      unitAmount: 80000,
      lineAmount: 80000,
      quantity: 1,
      seatTypeCode: 'STANDARD',
      maxOccupancy: 1,
    },
  ],
  tickets: [],
};

const detailCancelled: BookingDetail = {
  ...summaryPage2,
  paymentExpiresAt: null,
  paidAt: null,
  ticketsIssuedAt: null,
  availableActions: [],
  cancellation: {
    allowed: false,
    reason: 'not_paid',
    deadline: null,
    refundPercent: null,
    refundAmount: null,
  },
  refunds: [],
  items: [
    {
      kind: 'seat',
      seatId: '6294e99e-5174-40cf-868b-84d81ebe1b33',
      label: 'D5',
      unitAmount: 150000,
      lineAmount: 150000,
      quantity: 1,
      seatTypeCode: 'COUPLE',
      maxOccupancy: 2,
    },
  ],
  tickets: [],
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function LocationTracker() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderAccountOrders(initialPath = '/account/orders') {
  const queryClient = createTestQueryClient();
  const router = createMemoryRouter(
    [
      {
        path: '/account/orders',
        element: (
          <>
            <AccountOrdersPage />
            <LocationTracker />
          </>
        ),
      },
      {
        path: '/account/orders/:orderId',
        element: (
          <>
            <AccountOrderDetailPage />
            <LocationTracker />
          </>
        ),
      },
      {
        path: '/checkout/:orderId',
        element: (
          <>
            <h1>Checkout Destination</h1>
            <LocationTracker />
          </>
        ),
      },
      {
        path: '/showtimes',
        element: <h1>Showtimes Destination</h1>,
      },
    ],
    { initialEntries: [initialPath] },
  );

  const rendered = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  return { ...rendered, router, queryClient };
}

beforeEach(() => {
  useSessionMock.mockReturnValue({ user: customerA, status: 'authenticated' });
  vi.mocked(QRCode.toDataURL).mockImplementation((payload: unknown) =>
    Promise.resolve(`data:image/png;base64,QR_${String(payload)}`),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Customer booking history & order details (#234)', () => {
  it('shows empty state for a new customer account (distinct from load error)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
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
      ),
    );

    renderAccountOrders();

    expect(await screen.findByText('No bookings yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse showtimes' })).toHaveAttribute(
      'href',
      '/showtimes',
    );
  });

  it('paginates orders (including tied timestamps, no QR in list), opens detail, and preserves page on Back', async () => {
    const fetchMock = vi.fn().mockImplementation((input: string) => {
      const url = String(input);
      if (url === '/api/v1/me/orders?page=1&limit=20') {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: [summaryPaid, summarySameTimestamp],
            meta: {
              total: 3,
              page: 1,
              limit: 20,
              totalPages: 2,
              hasNextPage: true,
              hasPreviousPage: false,
            },
          }),
        );
      }
      if (url === '/api/v1/me/orders?page=2&limit=20') {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: [summaryPage2],
            meta: {
              total: 3,
              page: 2,
              limit: 20,
              totalPages: 2,
              hasNextPage: false,
              hasPreviousPage: true,
            },
          }),
        );
      }
      if (url === `/api/v1/me/orders/${ORDER_PAGE2_ID}`) {
        return Promise.resolve(jsonResponse({ success: true, data: detailCancelled }));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAccountOrders();

    expect(await screen.findByText('Example Movie')).toBeInTheDocument();
    expect(screen.getByText('Open Reservation Film')).toBeInTheDocument();
    // List never renders QR codes
    expect(screen.queryByRole('img', { name: /Entry QR code/i })).not.toBeInTheDocument();

    // Go to page 2
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Page Two Feature')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/account/orders?page=2');

    // Open cancelled order detail from page 2
    fireEvent.click(screen.getByRole('link', { name: /Page Two Feature/i }));
    expect(await screen.findByText('Booking cancelled')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Continue to checkout/i })).not.toBeInTheDocument();

    // Back to bookings preserves ?page=2
    fireEvent.click(screen.getByRole('link', { name: 'Back to bookings' }));
    expect(await screen.findByText('Page Two Feature')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/account/orders?page=2');
  });

  it('displays paid snapshot bill (0 VND item, >10M total), electronic tickets via #233, resend action, and no cancel/refund button', async () => {
    const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      const url = String(input);
      if (url === `/api/v1/me/orders/${ORDER_PAID_ID}`) {
        return Promise.resolve(jsonResponse({ success: true, data: detailPaidWithConcession }));
      }
      if (url === `/api/v1/orders/${ORDER_PAID_ID}/tickets/resend` && init?.method === 'POST') {
        return Promise.resolve(
          jsonResponse(
            { success: true, data: { requestId: '99999999-9999-4999-8999-999999999999' } },
            202,
          ),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAccountOrders(`/account/orders/${ORDER_PAID_ID}`);

    expect(await screen.findByRole('heading', { name: 'Electronic tickets' })).toBeInTheDocument();
    expect(screen.getByText('Promo Popcorn')).toBeInTheDocument();
    expect(screen.getByText('Free')).toBeInTheDocument();
    expect(screen.getAllByText(/12\.500\.000/).length).toBeGreaterThanOrEqual(1);
    expect(
      await screen.findByRole('img', { name: 'Entry QR code for seat A1' }),
    ).toBeInTheDocument();

    // Paid orders must not show cancel/refund buttons in Sprint 3
    expect(screen.queryByRole('button', { name: /cancel|refund/i })).not.toBeInTheDocument();

    // Resend tickets works via #233/#254
    fireEvent.click(screen.getByRole('button', { name: 'Resend tickets' }));
    expect(await screen.findByText(/Ticket resend request accepted/)).toBeInTheDocument();
  });

  it('links active pending orders to /checkout/:orderId and hides checkout link when pending order is already expired', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ success: true, data: detailPendingOpen }))
        .mockResolvedValueOnce(
          jsonResponse({
            success: true,
            data: { ...detailPendingOpen, expiresAt: '2026-01-01T00:00:00.000Z' },
          }),
        ),
    );

    const first = renderAccountOrders(`/account/orders/${ORDER_PENDING_ID}`);
    const checkoutLink = await screen.findByRole('link', { name: /Continue to checkout/i });
    expect(checkoutLink).toHaveAttribute('href', `/checkout/${ORDER_PENDING_ID}`);
    fireEvent.click(checkoutLink);
    expect(
      await screen.findByRole('heading', { name: 'Checkout Destination' }),
    ).toBeInTheDocument();
    first.unmount();

    // Already past expiresAt -> must not offer Continue to checkout
    renderAccountOrders(`/account/orders/${ORDER_PENDING_ID}`);
    expect(await screen.findByText('Payment not completed yet')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Continue to checkout/i })).not.toBeInTheDocument();
  });

  it('shows preparing state for paid order without tickets yet, not-found on 404 (wrong owner / guest order), and retry on load error', async () => {
    let errorAttempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string) => {
        const url = String(input);
        if (url === `/api/v1/me/orders/${ORDER_OTHER_ID}`) {
          return Promise.resolve(
            jsonResponse({ success: false, code: 'ORDER.NOT_FOUND', message: 'Not found' }, 404),
          );
        }
        if (url === `/api/v1/me/orders/${ORDER_PAID_ID}`) {
          errorAttempts += 1;
          if (errorAttempts === 1) {
            return Promise.reject(new TypeError('Failed to fetch'));
          }
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: {
                ...detailPaidWithConcession,
                ticketsIssuedAt: null,
                availableActions: [],
                tickets: [],
              },
            }),
          );
        }
        return Promise.reject(new Error(`Unexpected fetch: ${url}`));
      }),
    );

    // 1) Wrong owner / guest order -> 404 Not Found
    const first = renderAccountOrders(`/account/orders/${ORDER_OTHER_ID}`);
    expect(await screen.findByRole('heading', { name: 'Booking not found' })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /Entry QR code/i })).not.toBeInTheDocument();
    first.unmount();

    // 2) Network error -> Try again -> Paid but tickets still preparing
    renderAccountOrders(`/account/orders/${ORDER_PAID_ID}`);
    expect(await screen.findByText('Could not load booking details')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Preparing your electronic tickets')).toBeInTheDocument();
  });

  it('isolates cached order details and QR codes when switching customer accounts or signing out', async () => {
    let activeUser: SessionUser | null = customerA;
    useSessionMock.mockImplementation(() =>
      activeUser
        ? { user: activeUser, status: 'authenticated' }
        : { user: null, status: 'unauthenticated' },
    );

    const fetchMock = vi.fn().mockImplementation((input: string) => {
      const url = String(input);
      if (url === `/api/v1/me/orders/${ORDER_PAID_ID}`) {
        if (activeUser?.id === customerA.id) {
          return Promise.resolve(jsonResponse({ success: true, data: detailPaidWithConcession }));
        }
        return Promise.resolve(
          jsonResponse({ success: false, code: 'ORDER.NOT_FOUND', message: 'Not found' }, 404),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    const queryClient = createTestQueryClient();
    const renderTree = () => (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/account/orders/${ORDER_PAID_ID}`]}>
          <Routes>
            <Route path="/account/orders/:orderId" element={<AccountOrderDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const { rerender } = render(renderTree());

    // Customer A sees their QR & manual ticket code
    expect(await screen.findByTestId('ticket-manual-code')).toHaveTextContent(
      'ABCD EFGH JKLM NPQR',
    );

    // Switch session to Customer B -> Customer A's order & QR are wiped and 404 is shown
    activeUser = customerB;
    await act(async () => {
      rerender(renderTree());
    });

    expect(await screen.findByRole('heading', { name: 'Booking not found' })).toBeInTheDocument();
    expect(screen.queryByText('ABCD EFGH JKLM NPQR')).not.toBeInTheDocument();
    expect(
      queryClient.getQueryData(customerOrdersKeys.detail(customerA.id, ORDER_PAID_ID)),
    ).toBeUndefined();
  });
});
