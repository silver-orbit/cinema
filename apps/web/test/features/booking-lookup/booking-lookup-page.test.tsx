import type { BookingDetail, BookingSummary } from '@repo/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import QRCode from 'qrcode';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccessToken } from '@/api/client';
import { useSession } from '@/features/auth/session';
import { BookingLookupDetailPage } from '@/features/booking-lookup/booking-lookup-detail-page';
import { BookingLookupPage } from '@/features/booking-lookup/booking-lookup-page';
import { bookingLookupKeys } from '@/features/booking-lookup/booking-lookup.api';
import { createTestQueryClient } from '../../render';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('qrcode', () => ({
  default: {
    toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,MOCK_QR'),
  },
}));

const useSessionMock = vi.mocked(useSession);

const ORDER_ID_1 = 'e9a25399-ca49-4b36-aebd-74aebcb21181';
const ORDER_ID_2 = 'b1c2d3e4-5678-4abc-9def-1234567890ab';

const summary1: BookingSummary = {
  orderId: ORDER_ID_1,
  bookingCode: '7KDM3RXN8T',
  version: 3,
  status: 'paid',
  totalAmount: 230000,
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

const summary2: BookingSummary = {
  orderId: ORDER_ID_2,
  bookingCode: '9PQRS2TUVW',
  version: 2,
  status: 'paid',
  totalAmount: 120000,
  expiresAt: '2026-12-22T12:08:00.000Z',
  createdAt: '2026-12-22T12:00:00.000Z',
  currency: 'VND',
  screening: {
    showtimeId: 'c20435f4-eb07-46b5-9a62-1e792a45eb3e',
    cinemaName: 'Cinema B',
    roomName: 'Hall 3',
    movieTitle: 'Second Feature',
    startAt: '2026-12-22T14:00:00.000Z',
  },
};

const detail1: BookingDetail = {
  ...summary1,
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

const jsonResponse = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

function LocationTracker() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderLookupApp(initialPath = '/tickets') {
  const queryClient = createTestQueryClient();
  const router = createMemoryRouter(
    [
      {
        path: '/tickets',
        element: (
          <>
            <BookingLookupPage />
            <LocationTracker />
          </>
        ),
      },
      {
        path: '/tickets/:orderId',
        element: (
          <>
            <BookingLookupDetailPage />
            <LocationTracker />
          </>
        ),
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
  localStorage.clear();
  useSessionMock.mockReturnValue({ user: null, status: 'unauthenticated' });
  vi.mocked(QRCode.toDataURL).mockImplementation(() =>
    Promise.resolve('data:image/png;base64,MOCK_QR'),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('Guest booking lookup flow (#232)', () => {
  it('validates invalid email and invalid booking code before calling the API', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ success: false, code: 'UNAUTHORIZED' }, 401));
    vi.stubGlobal('fetch', fetchMock);

    renderLookupApp();
    expect(
      await screen.findByRole('heading', { name: 'Find your guest bookings' }),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Booking email/i), { target: { value: 'invalid' } });
    fireEvent.change(screen.getByLabelText(/Booking code/i), { target: { value: 'BAD10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));

    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(
      screen.getByText('Booking code must be 10 characters (A–Z excluding I, O and digits 2–9).'),
    ).toBeInTheDocument();

    // Only the initial session probe ran; POST /orders/lookup was never called
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('completes lookup without bookingCode, keeps PII/OTP out of URL and localStorage, handles pagination, detail, and Back', async () => {
    const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url === '/api/v1/orders/lookup' && method === 'POST') {
        return Promise.resolve(
          jsonResponse({ success: true, data: { expiresInMinutes: 10 } }, 202),
        );
      }
      if (url === '/api/v1/orders/lookup/verify' && method === 'POST') {
        return Promise.resolve(
          jsonResponse({ success: true, data: { expiresAt: '2026-12-21T12:20:00.000Z' } }, 200),
        );
      }
      if (url === '/api/v1/orders/lookup/results?page=1&limit=20') {
        // First call is initial unverified probe -> 401; later calls return page 1
        const verifyDone = fetchMock.mock.calls.some(
          ([calledUrl]) => String(calledUrl) === '/api/v1/orders/lookup/verify',
        );
        if (!verifyDone) {
          return Promise.resolve(jsonResponse({ success: false, code: 'UNAUTHORIZED' }, 401));
        }
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: [summary1],
            meta: {
              total: 2,
              page: 1,
              limit: 20,
              totalPages: 2,
              hasNextPage: true,
              hasPreviousPage: false,
            },
          }),
        );
      }
      if (url === '/api/v1/orders/lookup/results?page=2&limit=20') {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: [summary2],
            meta: {
              total: 2,
              page: 2,
              limit: 20,
              totalPages: 2,
              hasNextPage: false,
              hasPreviousPage: true,
            },
          }),
        );
      }
      if (url === `/api/v1/orders/lookup/results/${ORDER_ID_1}`) {
        return Promise.resolve(jsonResponse({ success: true, data: detail1 }));
      }
      if (url === `/api/v1/orders/${ORDER_ID_1}/tickets/resend` && method === 'POST') {
        return Promise.resolve(
          jsonResponse(
            { success: true, data: { requestId: '99999999-9999-4999-8999-999999999999' } },
            202,
          ),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${method} ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    const { router } = renderLookupApp();

    // Step 1: enter email only (optional bookingCode left blank)
    expect(
      await screen.findByRole('heading', { name: 'Find your guest bookings' }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Booking email/i), {
      target: { value: 'Guest@Example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));

    // Step 2: generic pre-verification message (does not reveal order existence)
    expect(
      await screen.findByRole('heading', { name: 'Enter verification code' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/If guest bookings exist for/i)).toBeInTheDocument();

    // Assert POST /orders/lookup sent normalized email and omitted bookingCode
    const lookupCall = fetchMock.mock.calls.find(([u]) => String(u) === '/api/v1/orders/lookup');
    expect(JSON.parse(String(lookupCall?.[1]?.body))).toEqual({ email: 'guest@example.com' });

    // Paste 6-digit OTP and verify
    const otpBoxes = screen.getAllByRole('textbox');
    fireEvent.paste(otpBoxes[0], { clipboardData: { getData: () => '654321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify & view bookings' }));

    // Step 3: verified list (page 1), no QR codes in list
    expect(await screen.findByRole('heading', { name: 'Your guest bookings' })).toBeInTheDocument();
    expect(await screen.findByText('Example Movie')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /Entry QR code/i })).not.toBeInTheDocument();

    // Navigate to page 2
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Second Feature')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/tickets?page=2');

    // Navigate back to page 1 and open booking detail
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(await screen.findByText('Example Movie')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: /Example Movie/i }));
    expect(await screen.findByRole('heading', { name: 'Electronic tickets' })).toBeInTheDocument();
    expect(screen.getByTestId('ticket-manual-code')).toHaveTextContent('ABCD EFGH JKLM NPQR');
    expect(
      await screen.findByRole('img', { name: 'Entry QR code for seat A1' }),
    ).toBeInTheDocument();

    // Separate ticket resend calls POST /orders/:id/tickets/resend with UUID Idempotency-Key (never /orders/lookup)
    fireEvent.click(screen.getByRole('button', { name: 'Resend tickets' }));
    expect(await screen.findByText(/Ticket resend request accepted/)).toBeInTheDocument();
    const resendTicketCall = fetchMock.mock.calls.find(
      ([u]) => String(u) === `/api/v1/orders/${ORDER_ID_1}/tickets/resend`,
    );
    expect(resendTicketCall).toBeDefined();
    const resendHeaders = resendTicketCall?.[1]?.headers as Headers;
    expect(resendHeaders.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);

    // Security check: URL and localStorage contain NO email, bookingCode, OTP, or ticketCode
    expect(screen.getByTestId('location').textContent).toBe(`/tickets/${ORDER_ID_1}`);
    expect(screen.getByTestId('location').textContent).not.toContain('guest@example.com');
    expect(screen.getByTestId('location').textContent).not.toContain('7KDM3RXN8T');
    expect(screen.getByTestId('location').textContent).not.toContain('654321');
    expect(screen.getByTestId('location').textContent).not.toContain('ABCDEFGHJKLMNPQR');
    expect(localStorage.length).toBe(0);

    // Browser Back returns to the verified bookings list
    await act(async () => {
      await router.navigate(-1);
    });
    expect(await screen.findByRole('heading', { name: 'Your guest bookings' })).toBeInTheDocument();
  });

  it('auto-opens the matching booking when optional bookingCode matches a single order', async () => {
    let verified = false;
    const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url === '/api/v1/orders/lookup' && method === 'POST') {
        return Promise.resolve(jsonResponse({ success: true }, 202));
      }
      if (url === '/api/v1/orders/lookup/verify' && method === 'POST') {
        verified = true;
        return Promise.resolve(jsonResponse({ success: true, data: {} }, 200));
      }
      if (url.startsWith('/api/v1/orders/lookup/results?')) {
        if (!verified) {
          return Promise.resolve(jsonResponse({ success: false, code: 'UNAUTHORIZED' }, 401));
        }
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: [summary1],
            meta: {
              total: 1,
              page: 1,
              limit: 20,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
          }),
        );
      }
      if (url === `/api/v1/orders/lookup/results/${ORDER_ID_1}`) {
        return Promise.resolve(jsonResponse({ success: true, data: detail1 }));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${method} ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderLookupApp();
    expect(
      await screen.findByRole('heading', { name: 'Find your guest bookings' }),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Booking email/i), {
      target: { value: 'guest@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/Booking code/i), {
      target: { value: '7kdm3-rxn8t' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));

    expect(
      await screen.findByRole('heading', { name: 'Enter verification code' }),
    ).toBeInTheDocument();
    const lookupCall = fetchMock.mock.calls.find(([u]) => String(u) === '/api/v1/orders/lookup');
    expect(JSON.parse(String(lookupCall?.[1]?.body))).toEqual({
      email: 'guest@example.com',
      bookingCode: '7KDM3RXN8T',
    });

    const otpBoxes = screen.getAllByRole('textbox');
    fireEvent.paste(otpBoxes[0], { clipboardData: { getData: () => '111222' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify & view bookings' }));

    // Automatically navigates straight to the matching booking detail
    expect(await screen.findByRole('heading', { name: 'Electronic tickets' })).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent(`/tickets/${ORDER_ID_1}`);
  });

  it('shows unmatched-code empty state (distinct from network error) when bookingCode has no match', async () => {
    let verified = false;
    const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url === '/api/v1/orders/lookup' && method === 'POST') {
        return Promise.resolve(jsonResponse({ success: true }, 202));
      }
      if (url === '/api/v1/orders/lookup/verify' && method === 'POST') {
        verified = true;
        return Promise.resolve(jsonResponse({ success: true, data: {} }, 200));
      }
      if (url.startsWith('/api/v1/orders/lookup/results?')) {
        if (!verified) {
          return Promise.resolve(jsonResponse({ success: false, code: 'UNAUTHORIZED' }, 401));
        }
        return Promise.resolve(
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
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${method} ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderLookupApp();
    expect(
      await screen.findByRole('heading', { name: 'Find your guest bookings' }),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Booking email/i), {
      target: { value: 'guest@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/Booking code/i), {
      target: { value: '9ZZZZ9ZZZZ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));

    expect(
      await screen.findByRole('heading', { name: 'Enter verification code' }),
    ).toBeInTheDocument();
    const otpBoxes = screen.getAllByRole('textbox');
    fireEvent.paste(otpBoxes[0], { clipboardData: { getData: () => '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify & view bookings' }));

    expect(
      await screen.findByRole('heading', { name: 'No guest booking matched that booking code' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Look up all bookings without a code' }),
    ).toBeInTheDocument();
  });

  it('handles wrong/expired OTP (422), OTP resend cooldown, and 429 Retry-After', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let lookupCalls = 0;

    const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.startsWith('/api/v1/orders/lookup/results?')) {
        return Promise.resolve(jsonResponse({ success: false, code: 'UNAUTHORIZED' }, 401));
      }
      if (url === '/api/v1/orders/lookup' && method === 'POST') {
        lookupCalls += 1;
        if (lookupCalls === 1) {
          return Promise.resolve(jsonResponse({ success: true }, 202));
        }
        return Promise.resolve(
          jsonResponse({ success: false, code: 'TOO_MANY_REQUESTS', message: 'Too soon' }, 429, {
            'Retry-After': '90',
          }),
        );
      }
      if (url === '/api/v1/orders/lookup/verify' && method === 'POST') {
        return Promise.resolve(
          jsonResponse({ success: false, code: 'AUTH.OTP_INVALID', message: 'Invalid OTP' }, 422),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${method} ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderLookupApp();
    expect(
      await screen.findByRole('heading', { name: 'Find your guest bookings' }),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Booking email/i), {
      target: { value: 'guest@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));

    expect(
      await screen.findByRole('heading', { name: 'Enter verification code' }),
    ).toBeInTheDocument();

    // Resend button starts disabled for 60s
    expect(screen.getByRole('button', { name: /Resend code \(60s\)/ })).toBeDisabled();

    // Invalid/expired OTP returns 422
    const otpBoxes = screen.getAllByRole('textbox');
    fireEvent.paste(otpBoxes[0], { clipboardData: { getData: () => '000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify & view bookings' }));
    expect(
      await screen.findByText(
        'The verification code is invalid or expired. Check your email or request a new code.',
      ),
    ).toBeInTheDocument();

    // Advance 61s, click Resend code -> server returns 429 Retry-After: 90
    await act(async () => {
      vi.advanceTimersByTime(61_000);
    });
    const resendBtn = screen.getByRole('button', { name: 'Resend code' });
    expect(resendBtn).toBeEnabled();
    fireEvent.click(resendBtn);

    expect(
      await screen.findByText('You can request a new code in 90 seconds.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Resend code \(90s\)/ })).toBeDisabled();
  });

  it('restores verified bookings on reload when the 10-minute lookup cookie is active, and handles network error with retry', async () => {
    let attempts = 0;
    const fetchMock = vi.fn().mockImplementation((input: string) => {
      if (String(input).startsWith('/api/v1/orders/lookup/results?')) {
        attempts += 1;
        if (attempts === 1) {
          return Promise.reject(new TypeError('Failed to fetch'));
        }
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: [summary1],
            meta: {
              total: 1,
              page: 1,
              limit: 20,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
          }),
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${String(input)}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderLookupApp('/tickets');

    // Network error on probe is clearly distinguished from empty results
    expect(await screen.findByText('Connection problem')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    // Retrying restores the active cookie-backed verified list
    expect(await screen.findByRole('heading', { name: 'Your guest bookings' })).toBeInTheDocument();
    expect(screen.getByText('Example Movie')).toBeInTheDocument();
  });

  it('clears cached orders and QR codes when changing email / starting over or when session expires (401)', async () => {
    const fetchMock = vi.fn().mockImplementation((input: string) => {
      const url = String(input);
      if (url === `/api/v1/orders/lookup/results/${ORDER_ID_1}`) {
        return Promise.resolve(jsonResponse({ success: true, data: detail1 }));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    const { queryClient } = renderLookupApp(`/tickets/${ORDER_ID_1}`);

    expect(await screen.findByText('ABCD EFGH JKLM NPQR')).toBeInTheDocument();
    expect(
      await screen.findByRole('img', { name: 'Entry QR code for seat A1' }),
    ).toBeInTheDocument();

    // Click Change email / Start over -> immediately clears cache and shows Step 1 with zero stale orders/QR
    fireEvent.click(screen.getByRole('button', { name: 'Change email / Start over' }));

    expect(
      await screen.findByRole('heading', { name: 'Find your guest bookings' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('ABCD EFGH JKLM NPQR')).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /Entry QR code/i })).not.toBeInTheDocument();
    expect(queryClient.getQueryData(bookingLookupKeys.detail(ORDER_ID_1))).toBeUndefined();
  });

  it('redirects to verification with expiry notice on 401 and shows not found on 404 (cross-email / customer order)', async () => {
    // 1) 401 session expiry on detail reload
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(jsonResponse({ success: false, code: 'UNAUTHORIZED' }, 401)),
    );

    const first = renderLookupApp(`/tickets/${ORDER_ID_1}`);
    expect(await screen.findByText('Verification session expired')).toBeInTheDocument();
    expect(screen.queryByTestId('ticket-manual-code')).not.toBeInTheDocument();
    first.unmount();

    // 2) 404 ORDER.NOT_FOUND (customer order or another guest's email)
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          jsonResponse(
            { success: false, code: 'ORDER.NOT_FOUND', message: 'Order not found' },
            404,
          ),
        ),
    );

    renderLookupApp(`/tickets/${ORDER_ID_2}`);
    expect(await screen.findByRole('heading', { name: 'Booking not found' })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /Entry QR code/i })).not.toBeInTheDocument();
  });

  /** Answers by path, so background session checks do not disturb the order of calls. */
  function stubLookupApi(overrides: Record<string, () => Response> = {}) {
    const calls: { path: string; headers: Headers }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init: RequestInit) => {
        const path = url.replace('/api/v1', '').split('?')[0];
        calls.push({ path, headers: init.headers as Headers });
        const answer = overrides[path];
        if (answer) return Promise.resolve(answer());
        if (path === `/orders/lookup/results/${ORDER_ID_1}`)
          return Promise.resolve(jsonResponse({ success: true, data: detail1 }));
        return Promise.resolve(new Response(null, { status: 204 }));
      }),
    );
    return calls;
  }

  it('resends guest tickets with the lookup session even while a customer is signed in', async () => {
    setAccessToken('customer-token');
    try {
      const path = `/orders/${ORDER_ID_1}/tickets/resend`;
      const calls = stubLookupApi({
        [path]: () => jsonResponse({ success: true, data: { requestId: ORDER_ID_2 } }, 202),
      });
      renderLookupApp(`/tickets/${ORDER_ID_1}`);
      fireEvent.click(await screen.findByRole('button', { name: 'Resend tickets' }));
      expect(await screen.findByText(/Ticket resend request accepted/)).toBeInTheDocument();
      const resend = calls.find((call) => call.path === path);
      expect(resend?.headers.has('Authorization')).toBe(false);
      expect(resend?.headers.has('Idempotency-Key')).toBe(true);
    } finally {
      setAccessToken(undefined);
    }
  });

  it('hides tickets left on screen once the lookup ends, but survives a network error', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let answer: () => Response = () => jsonResponse({ success: true, data: detail1 });
    stubLookupApi({ [`/orders/lookup/results/${ORDER_ID_1}`]: () => answer() });
    renderLookupApp(`/tickets/${ORDER_ID_1}`);
    expect(await screen.findByTestId('ticket-manual-code')).toBeInTheDocument();

    answer = () => {
      throw new TypeError('offline');
    };
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(screen.getByTestId('ticket-manual-code')).toBeInTheDocument();

    answer = () => jsonResponse({ success: false, code: 'UNAUTHORIZED', message: 'x' }, 401);
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(await screen.findByText('Verification session expired')).toBeInTheDocument();
    expect(screen.queryByTestId('ticket-manual-code')).not.toBeInTheDocument();
  });

  it('forgets the expiry notice, so coming Back checks the session again', async () => {
    stubLookupApi({
      [`/orders/lookup/results/${ORDER_ID_1}`]: () =>
        jsonResponse({ success: false, code: 'UNAUTHORIZED', message: 'x' }, 401),
    });
    const { router } = renderLookupApp(`/tickets/${ORDER_ID_1}`);
    expect(await screen.findByText('Verification session expired')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/tickets');
    expect(router.state.location.state).toBeNull();
  });

  it('ends the lookup on the server when starting over', async () => {
    const calls = stubLookupApi();
    renderLookupApp(`/tickets/${ORDER_ID_1}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Change email / Start over' }));
    expect(
      await screen.findByRole('heading', { name: 'Find your guest bookings' }),
    ).toBeInTheDocument();
    expect(calls.filter((call) => call.path === '/orders/lookup/logout')).toHaveLength(1);
  });

  it('counts down before another code can be requested after a 429', async () => {
    stubLookupApi({
      '/orders/lookup/results': () => jsonResponse({ success: false, code: 'UNAUTHORIZED' }, 401),
      '/orders/lookup': () =>
        jsonResponse({ success: false, code: 'AUTH.OTP_RESEND_TOO_SOON', message: 'Wait' }, 429, {
          'Retry-After': '42',
        }),
    });
    renderLookupApp();
    fireEvent.change(await screen.findByLabelText(/Booking email/i), {
      target: { value: 'guest@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    expect(
      await screen.findByRole('button', { name: /Send verification code \(42s\)/ }),
    ).toBeDisabled();
  });
});
