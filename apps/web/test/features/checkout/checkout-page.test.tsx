import { checkoutSchema } from '@repo/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckoutResponseData } from '@/api/generated/model';
import { useSession, type SessionUser } from '@/features/auth/session';
import { CheckoutPage } from '@/features/checkout/checkout-page';
import { checkoutRedirector } from '@/features/checkout/checkout.navigation';
import { setAppLanguage } from '@/i18n';
import { createTestQueryClient } from '../../render';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const useSessionMock = vi.mocked(useSession);

const ORDER_ID = '4aade7a2-d45b-4a36-83df-f060bf1dbd5e';
const SHOWTIME_ID = 'fdb02719-bdc6-4855-b25c-71889da36724';

const customerUser: SessionUser = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'customer@example.com',
  fullName: 'Customer Demo',
  phone: null,
  dateOfBirth: null,
  role: 'customer',
  cinemaId: null,
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00Z',
};

function makeCheckout(overrides: Partial<CheckoutResponseData> = {}): CheckoutResponseData {
  const now = Date.now();
  const data: CheckoutResponseData = {
    ticketsIssuedAt: null,
    availableActions: [],
    cancellationPolicy: {
      refundable: false,
      deadline: null,
      refundPercent: null,
      refundAmount: null,
    },
    orderId: ORDER_ID,
    bookingCode: 'C8A3B4J5X2',
    status: 'pending',
    version: 1,
    expiresAt: new Date(now + 4 * 60_000).toISOString(),
    paymentExpiresAt: null,
    currency: 'VND',
    totalAmount: 210000,
    screening: {
      showtimeId: SHOWTIME_ID,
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
        seatTypeCode: 'COUPLE',
        maxOccupancy: 2,
        quantity: 1,
        unitAmount: 150000,
        lineAmount: 150000,
      },
      {
        kind: 'concession',
        concessionId: 'a1a99e69-b99a-4ae6-a63e-71d08f93a60f',
        label: 'Cola',
        quantity: 2,
        unitAmount: 30000,
        lineAmount: 60000,
      },
      {
        kind: 'concession',
        concessionId: 'b2b99e69-b99a-4ae6-a63e-71d08f93a60f',
        label: 'Welcome Water',
        quantity: 1,
        unitAmount: 0,
        lineAmount: 0,
      },
    ],
    ...overrides,
  };
  // Keep every test fixture strictly compliant with @repo/contracts checkoutSchema.
  checkoutSchema.parse(data);
  return data;
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  });
}

function checkoutSuccess(data: CheckoutResponseData) {
  return jsonResponse({
    success: true,
    data,
    message: 'OK',
    timestamp: new Date().toISOString(),
  });
}

function renderCheckout(initialUrl = `/checkout/${ORDER_ID}`) {
  const queryClient = createTestQueryClient();
  const router = createMemoryRouter(
    [
      { path: '/checkout/:orderId', Component: CheckoutPage },
      { path: '/showtimes/:id/seats', element: <div>Seat Wizard Target</div> },
      { path: '/movies', element: <div>Movies Target</div> },
      { path: '/login', element: <div>Login Target</div> },
      { path: '/', element: <div>Home Target</div> },
    ],
    { initialEntries: [initialUrl] },
  );
  const rendered = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...rendered, router, queryClient };
}

beforeEach(() => {
  useSessionMock.mockReturnValue({ user: null, status: 'unauthenticated' });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('CheckoutPage', () => {
  it.each([120000, -120000])(
    'uses server deadlines with a client clock offset of %i ms',
    async (skew) => {
      const serverNow = Date.now() - skew;
      const deadline = new Date(serverNow + 30000).toISOString();
      const bill = makeCheckout({
        status: 'pending_payment',
        version: 2,
        paymentExpiresAt: deadline,
        expiresAt: new Date(serverNow + 90000).toISOString(),
      });
      const assign = vi.spyOn(checkoutRedirector, 'assign').mockImplementation(() => {});
      let expired = false;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_url: string, init?: RequestInit) => {
          if (init?.method === 'POST')
            return jsonResponse({
              success: true,
              data: {
                paymentId: SHOWTIME_ID,
                checkoutUrl: 'https://example.org/pay',
                paymentExpiresAt: deadline,
              },
            });
          return jsonResponse({
            success: true,
            data: bill,
            message: 'OK',
            timestamp: expired ? deadline : new Date(serverNow).toISOString(),
          });
        }),
      );
      renderCheckout();
      const button = await screen.findByRole('button', { name: /Continue to payment/ });
      expect(screen.getByRole('timer')).toHaveAccessibleName('Checkout closes in 00:30');
      fireEvent.click(button);
      await waitFor(() => expect(assign).toHaveBeenCalledOnce());
      expired = true;
      await waitFor(() => expect(button).toBeEnabled());
      fireEvent.click(button);
      await screen.findByRole('heading', { name: 'Verifying your payment' });
      expect(assign).toHaveBeenCalledOnce();
    },
  );

  it.each(['paid', 'cancelled', 'expired', 'short link', 'failed refresh'] as const)(
    'blocks navigation after confirmation with %s',
    async (mode) => {
      let sent = false;
      const assign = vi.spyOn(checkoutRedirector, 'assign').mockImplementation(() => {});
      const deadline = new Date(Date.now() + 60000).toISOString();
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_url: string, init?: RequestInit) => {
          if (init?.method === 'POST') {
            sent = true;
            return jsonResponse({
              success: true,
              data: {
                paymentId: SHOWTIME_ID,
                checkoutUrl: 'https://example.org/pay',
                paymentExpiresAt: deadline,
                checkoutExpiresAt: mode === 'short link' ? new Date(0).toISOString() : deadline,
              },
            });
          }
          if (!sent) return checkoutSuccess(makeCheckout());
          if (mode === 'failed refresh')
            return jsonResponse(
              { code: 'SERVICE_UNAVAILABLE', message: 'Unavailable', success: false },
              503,
            );
          return checkoutSuccess(
            makeCheckout({
              version: 2,
              status: mode === 'short link' ? 'pending_payment' : mode,
              paymentExpiresAt: deadline,
            }),
          );
        }),
      );
      renderCheckout();
      fireEvent.click(await screen.findByRole('button', { name: /Confirm & pay/ }));
      await screen.findByText(
        mode === 'failed refresh' ? 'Could not refresh order status' : 'Order v2',
      );
      expect(assign).not.toHaveBeenCalled();
    },
  );

  it('renders pending bill details, edit link, confirms payment once with version, handles 409 reload, and cancels with confirmation', async () => {
    const pendingV1 = makeCheckout({ status: 'pending', version: 1, totalAmount: 210000 });
    const pendingV2 = makeCheckout({ status: 'pending', version: 2, totalAmount: 230000 });
    const cancelledV3 = makeCheckout({ status: 'cancelled', version: 3, totalAmount: 230000 });

    let currentBill = pendingV1;
    let paymentAttempt = 0;
    let resolveSecondPayment!: (res: Response) => void;
    const paymentRequests: Array<{ body: string }> = [];
    const deleteCalls: string[] = [];

    const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();

      if (method === 'GET' && url === `/api/v1/orders/${ORDER_ID}`) {
        return Promise.resolve(checkoutSuccess(currentBill));
      }
      if (method === 'POST' && url === `/api/v1/orders/${ORDER_ID}/payment`) {
        paymentAttempt += 1;
        paymentRequests.push({ body: String(init?.body ?? '') });
        if (paymentAttempt === 1) {
          currentBill = pendingV2;
          return Promise.resolve(
            jsonResponse(
              {
                success: false,
                code: 'ORDER.VERSION_CONFLICT',
                message: 'Version conflict',
              },
              409,
            ),
          );
        }
        return new Promise<Response>((resolve) => {
          resolveSecondPayment = resolve;
        });
      }
      if (method === 'DELETE' && url === `/api/v1/orders/${ORDER_ID}?version=2`) {
        deleteCalls.push(url);
        currentBill = cancelledV3;
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return Promise.reject(new Error(`Unexpected request: ${method} ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);
    const assignSpy = vi.spyOn(checkoutRedirector, 'assign').mockImplementation(() => {});

    const firstRender = renderCheckout();

    expect(await screen.findByRole('heading', { name: 'Review your bill' })).toBeInTheDocument();
    expect(screen.getByText('Stellar Odyssey')).toBeInTheDocument();
    expect(screen.getByText('CTS Demo Cinema')).toBeInTheDocument();
    expect(screen.getByText('Room 1')).toBeInTheDocument();
    expect(screen.getByText('20/12/2026')).toBeInTheDocument();
    expect(screen.getByText('19:00')).toBeInTheDocument();
    expect(screen.getByText('C8A3B4J5X2')).toBeInTheDocument();
    expect(screen.getByText('Seat A1')).toBeInTheDocument();
    expect(screen.getByText('COUPLE')).toBeInTheDocument();
    expect(screen.getByText('For 2')).toBeInTheDocument();
    expect(screen.getByText('Cola')).toBeInTheDocument();
    expect(screen.getByText('Welcome Water')).toBeInTheDocument();
    expect(screen.getByText('Free')).toBeInTheDocument();
    expect(screen.getAllByText(/210\.000\s*₫/).length).toBeGreaterThan(0);
    expect(screen.getByRole('timer')).toBeInTheDocument();

    const editLink = screen.getByRole('link', { name: /Edit selection/ });
    expect(editLink).toHaveAttribute(
      'href',
      `/showtimes/${SHOWTIME_ID}/seats?orderId=${ORDER_ID}&version=1`,
    );

    // First confirm hits 409 conflict → reloads latest bill (v2, 230.000 ₫).
    fireEvent.click(screen.getByRole('button', { name: /Confirm & pay/ }));
    expect(
      await screen.findByText(/This order was updated elsewhere\. Reloading your latest bill\./),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('Order v2')).toBeInTheDocument();
    });
    expect(paymentRequests[0]?.body).toBe(JSON.stringify({ version: 1 }));
    expect(screen.getByRole('link', { name: /Edit selection/ })).toHaveAttribute(
      'href',
      `/showtimes/${SHOWTIME_ID}/seats?orderId=${ORDER_ID}&version=2`,
    );

    // Rapid double-click on Confirm sends only ONE POST /orders/:id/payment with version 2.
    const confirmButton = screen.getByRole('button', { name: /Confirm & pay/ });
    fireEvent.click(confirmButton);
    fireEvent.click(confirmButton);
    await waitFor(() => {
      expect(paymentRequests).toHaveLength(2);
    });
    expect(paymentRequests[1]?.body).toBe(JSON.stringify({ version: 2 }));

    currentBill = makeCheckout({
      status: 'pending_payment',
      version: 3,
      paymentExpiresAt: new Date(Date.now() + 300000).toISOString(),
      expiresAt: new Date(Date.now() + 360000).toISOString(),
    });
    resolveSecondPayment(
      jsonResponse({
        success: true,
        data: {
          paymentId: '0194f0c2-8a11-7000-8000-abcdef123456',
          checkoutUrl: 'https://pay.payos.vn/web/fake_1000000000001',
          paymentExpiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
        },
        message: 'OK',
        timestamp: new Date().toISOString(),
      }),
    );

    await waitFor(() => {
      expect(assignSpy).toHaveBeenCalledWith('https://pay.payos.vn/web/fake_1000000000001');
    });

    firstRender.unmount();
    currentBill = pendingV2;
    renderCheckout();
    await screen.findByText('Order v2');
    // Cancel order requires explicit confirmation, sends DELETE with ?version=2, and reloads cancelled status.
    fireEvent.click(screen.getByRole('button', { name: /Cancel order/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Cancel this order?')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel order' }));

    expect(await screen.findByRole('heading', { name: 'Order cancelled' })).toBeInTheDocument();
    expect(deleteCalls).toEqual([`/api/v1/orders/${ORDER_ID}?version=2`]);
    expect(screen.queryByRole('button', { name: /Confirm & pay/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Edit selection/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Choose seats again' })).toHaveAttribute(
      'href',
      `/showtimes/${SHOWTIME_ID}/seats`,
    );
  });

  it('handles pending_payment before and after paymentExpiresAt, locking edits and hiding pay link during reconciliation', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const baseNow = Date.parse('2026-12-20T03:00:00.000Z');
    vi.setSystemTime(baseNow);

    const pendingPayment = makeCheckout({
      status: 'pending_payment',
      version: 2,
      paymentExpiresAt: new Date(baseNow + 2_000).toISOString(),
      expiresAt: new Date(baseNow + 62_000).toISOString(),
    });

    let getCalls = 0;
    const postCalls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        if (method === 'GET' && url === `/api/v1/orders/${ORDER_ID}`) {
          getCalls += 1;
          return Promise.resolve(checkoutSuccess(pendingPayment));
        }
        if (method === 'POST' && url === `/api/v1/orders/${ORDER_ID}/payment`) {
          postCalls.push(String(init?.body ?? ''));
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: {
                paymentId: 'pay-existing',
                checkoutUrl: 'https://pay.payos.vn/web/reused_link',
                paymentExpiresAt: pendingPayment.paymentExpiresAt!,
              },
              message: 'OK',
              timestamp: new Date().toISOString(),
            }),
          );
        }
        return Promise.reject(new Error(`Unexpected ${method} ${url}`));
      }),
    );
    const assignSpy = vi.spyOn(checkoutRedirector, 'assign').mockImplementation(() => {});

    renderCheckout();

    expect(
      await screen.findByRole('heading', { name: 'Complete your payment' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Edit selection/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cancel order/ })).toBeInTheDocument();
    expect(screen.getByText('Checkout closes in')).toBeInTheDocument();

    // Before paymentExpiresAt: Continue to payment reuses the active link.
    fireEvent.click(screen.getByRole('button', { name: /Continue to payment/ }));
    await waitFor(() => {
      expect(assignSpy).toHaveBeenCalledWith('https://pay.payos.vn/web/reused_link');
    });
    expect(postCalls).toEqual([JSON.stringify({ version: 2 })]);

    const callsBeforeBoundary = getCalls;

    // Cross paymentExpiresAt -> switches into reconciliation minute, removes Continue to payment, refetches once.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_100);
    });

    expect(
      await screen.findByRole('heading', { name: 'Verifying your payment' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Continue to payment/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Edit selection/ })).not.toBeInTheDocument();
    expect(screen.getByText('Verification ends in')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Check status now/ })).toBeInTheDocument();
    expect(getCalls).toBeGreaterThan(callsBeforeBoundary);
    expect(postCalls).toHaveLength(1);

    // Cross expiresAt -> switches into Expired and locks actions.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_500);
    });

    expect(await screen.findByRole('heading', { name: 'Order expired' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Check status now/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Choose seats again' })).toHaveAttribute(
      'href',
      `/showtimes/${SHOWTIME_ID}/seats`,
    );
  });

  it('renders expired, cancelled, and paid fixtures with exact locked controls', async () => {
    const expired = makeCheckout({
      status: 'expired',
      version: 2,
      expiresAt: '2026-12-20T02:00:00.000Z',
    });
    const paidPastDeadline = makeCheckout({
      status: 'paid',
      version: 3,
      paymentExpiresAt: '2026-12-20T01:59:00.000Z',
      expiresAt: '2026-12-20T02:00:00.000Z',
    });

    let activeFixture = expired;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => Promise.resolve(checkoutSuccess(activeFixture))),
    );

    const first = renderCheckout();
    expect(await screen.findByRole('heading', { name: 'Order expired' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Confirm & pay/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Edit selection/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Choose seats again' })).toHaveAttribute(
      'href',
      `/showtimes/${SHOWTIME_ID}/seats`,
    );
    first.unmount();

    // Paid stays paid even when expiresAt is in the past.
    activeFixture = paidPastDeadline;
    renderCheckout();
    expect(await screen.findByRole('heading', { name: 'Payment confirmed' })).toBeInTheDocument();
    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.getByText('Payment confirmed. Preparing your tickets')).toBeInTheDocument();
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Confirm & pay/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Edit selection/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cancel order/ })).not.toBeInTheDocument();
  });

  it('shows Order not found on 404 ORDER.NOT_FOUND and invalid order UUIDs', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          success: false,
          code: 'ORDER.NOT_FOUND',
          message: 'Order not found',
        },
        404,
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const missing = renderCheckout();
    expect(await screen.findByRole('heading', { name: 'Order not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      `/login?returnTo=${encodeURIComponent(`/checkout/${ORDER_ID}`)}`,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    missing.unmount();

    fetchMock.mockClear();
    renderCheckout('/checkout/not-a-valid-uuid');
    expect(await screen.findByRole('heading', { name: 'Order not found' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('waits for session bootstrap on reload and uses the original guest session cookie without tokens in URL', async () => {
    const bill = makeCheckout({ status: 'pending' });
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(checkoutSuccess(bill)));
    vi.stubGlobal('fetch', fetchMock);

    // 1. Session still bootstrapping on hard reload -> shows loading skeleton and does not call GET /orders yet.
    useSessionMock.mockReturnValue({ user: null, status: 'loading' });
    const first = renderCheckout();
    expect(screen.getByRole('status', { name: 'Loading order checkout' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    first.unmount();

    // 2. Guest session settled (unauthenticated) -> calls GET /orders/:id with credentials: 'include' and no Bearer header.
    useSessionMock.mockReturnValue({ user: null, status: 'unauthenticated' });
    const second = renderCheckout();
    expect(await screen.findByRole('heading', { name: 'Review your bill' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/v1/orders/${ORDER_ID}`);
    expect(init.credentials).toBe('include');
    const headers = new Headers(init.headers);
    expect(headers.get('authorization')).toBeNull();
    second.unmount();

    // 3. Simulated guest browser reload -> fresh GET /orders/:id returns identical bill.
    renderCheckout();
    expect(await screen.findByRole('heading', { name: 'Review your bill' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('recovers from temporary errors (503/429) on bill read and temporary errors on payment confirmation', async () => {
    const bill = makeCheckout({ status: 'pending' });
    let readCount = 0;
    const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'GET' && url === `/api/v1/orders/${ORDER_ID}`) {
        readCount += 1;
        if (readCount === 1) {
          return Promise.resolve(
            jsonResponse(
              {
                success: false,
                code: 'TOO_MANY_REQUESTS',
                message: 'Rate limited',
              },
              429,
              { 'Retry-After': '15' },
            ),
          );
        }
        return Promise.resolve(checkoutSuccess(bill));
      }
      if (method === 'POST' && url === `/api/v1/orders/${ORDER_ID}/payment`) {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              code: 'SERVICE_UNAVAILABLE',
              message: 'Provider unavailable',
            },
            503,
          ),
        );
      }
      return Promise.reject(new Error(`Unexpected ${method} ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCheckout();

    expect(
      await screen.findByText('Too many requests. Try again in 15 seconds.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('heading', { name: 'Review your bill' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Confirm & pay/ }));
    expect(
      await screen.findByText('The service is temporarily unavailable. Please try again later.'),
    ).toBeInTheDocument();
    // Button stays enabled for safe retry.
    expect(screen.getByRole('button', { name: /Confirm & pay/ })).toBeEnabled();
  });

  it('never marks an order paid from PayOS return/cancel URL params and only shows paid after server confirms', async () => {
    useSessionMock.mockReturnValue({ user: customerUser, status: 'authenticated' });
    const now = Date.now();
    const awaitingBill = makeCheckout({
      status: 'pending_payment',
      version: 2,
      paymentExpiresAt: new Date(now + 3 * 60_000).toISOString(),
      expiresAt: new Date(now + 4 * 60_000).toISOString(),
    });
    const paidBill = makeCheckout({
      status: 'paid',
      version: 3,
      paymentExpiresAt: new Date(now + 3 * 60_000).toISOString(),
      expiresAt: new Date(now + 4 * 60_000).toISOString(),
    });

    let serverBill = awaitingBill;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => Promise.resolve(checkoutSuccess(serverBill))),
    );

    // 1. PayOS return URL says status=PAID, but server still returns pending_payment -> MUST NOT show Paid!
    const ret = renderCheckout(`/checkout/${ORDER_ID}?code=00&status=PAID&cancel=false`);
    expect(
      await screen.findByRole('heading', { name: 'Complete your payment' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Returned from the payment page')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Payment confirmed' })).not.toBeInTheDocument();
    expect(screen.queryByText('Payment confirmed. Preparing your tickets')).not.toBeInTheDocument();

    // Server later confirms paid -> clicking Refresh status transitions to Payment confirmed.
    serverBill = paidBill;
    fireEvent.click(screen.getByRole('button', { name: /Refresh status/ }));
    expect(await screen.findByRole('heading', { name: 'Payment confirmed' })).toBeInTheDocument();
    expect(screen.getByText('Payment confirmed. Preparing your tickets')).toBeInTheDocument();
    ret.unmount();

    // 2. PayOS cancel URL while server still returns pending_payment -> shows cancel notice and allows continuing.
    serverBill = awaitingBill;
    renderCheckout(`/checkout/${ORDER_ID}?code=00&status=CANCELLED&cancel=true`);
    expect(
      await screen.findByText('Payment was not completed on the payment page'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Continue to payment/ })).toBeEnabled();
  });

  it('reloads the updated bill on 409 ORDER.PRICE_CHANGED, shows the new total, and confirms with the new version', async () => {
    const billV1 = makeCheckout({ status: 'pending', version: 1, totalAmount: 210000 });
    const billV2 = makeCheckout({
      status: 'pending',
      version: 2,
      totalAmount: 245000,
      items: [
        {
          kind: 'seat',
          seatId: 'c4651616-c596-427b-8837-623f9a476002',
          label: 'A1',
          seatTypeCode: 'COUPLE',
          maxOccupancy: 2,
          quantity: 1,
          unitAmount: 185000,
          lineAmount: 185000,
        },
        {
          kind: 'concession',
          concessionId: 'a1a99e69-b99a-4ae6-a63e-71d08f93a60f',
          label: 'Cola',
          quantity: 2,
          unitAmount: 30000,
          lineAmount: 60000,
        },
      ],
    });

    let currentBill = billV1;
    let failFirstPriceReload = true;
    const paymentBodies: Array<{ version: number }> = [];
    const deleteUrls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        if (method === 'GET' && url === `/api/v1/orders/${ORDER_ID}`) {
          if (currentBill === billV2 && failFirstPriceReload) {
            failFirstPriceReload = false;
            return Promise.resolve(
              jsonResponse(
                {
                  success: false,
                  code: 'SERVICE_UNAVAILABLE',
                  message: 'Temporary reload failure',
                },
                503,
              ),
            );
          }
          return Promise.resolve(checkoutSuccess(currentBill));
        }
        if (method === 'DELETE' && url.startsWith(`/api/v1/orders/${ORDER_ID}?`)) {
          deleteUrls.push(url);
          // Stale cancel with version=1 gets 409 ORDER.VERSION_CONFLICT.
          return Promise.resolve(
            jsonResponse(
              {
                success: false,
                code: 'ORDER.VERSION_CONFLICT',
                message: 'Version conflict',
              },
              409,
            ),
          );
        }
        if (method === 'POST' && url === `/api/v1/orders/${ORDER_ID}/payment`) {
          const body = JSON.parse(String(init?.body ?? '{}')) as { version: number };
          paymentBodies.push(body);
          if (body.version === 1) {
            // Server saved the updated bill (v2, 245.000 ₫) and returns 409 ORDER.PRICE_CHANGED.
            currentBill = billV2;
            return Promise.resolve(
              jsonResponse(
                {
                  success: false,
                  code: 'ORDER.PRICE_CHANGED',
                  message: 'Prices have changed; review the updated bill before paying',
                },
                409,
              ),
            );
          }
          currentBill = makeCheckout({
            ...billV2,
            status: 'pending_payment',
            version: 3,
            paymentExpiresAt: new Date(Date.now() + 300000).toISOString(),
            expiresAt: new Date(Date.now() + 360000).toISOString(),
          });
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: {
                paymentId: '0194f0c2-8a11-7000-8000-abcdef999999',
                checkoutUrl: 'https://pay.payos.vn/web/price_updated_v2',
                paymentExpiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
              },
              message: 'OK',
              timestamp: new Date().toISOString(),
            }),
          );
        }
        return Promise.reject(new Error(`Unexpected ${method} ${url}`));
      }),
    );
    const assignSpy = vi.spyOn(checkoutRedirector, 'assign').mockImplementation(() => {});

    renderCheckout();

    expect(await screen.findByText('Order v1')).toBeInTheDocument();
    expect(screen.getAllByText(/210\.000\s*₫/).length).toBeGreaterThan(0);

    // 1. Stale cancel sends ?version=1 and recovers cleanly on 409 ORDER.VERSION_CONFLICT.
    fireEvent.click(screen.getByRole('button', { name: /Cancel order/ }));
    const cancelDialog = await screen.findByRole('dialog');
    fireEvent.click(within(cancelDialog).getByRole('button', { name: 'Cancel order' }));
    expect(
      await screen.findByText(/This order was updated elsewhere\. Reloading your latest bill\./),
    ).toBeInTheDocument();
    expect(deleteUrls).toEqual([`/api/v1/orders/${ORDER_ID}?version=1`]);

    // 2. Confirm with v1 hits 409 ORDER.PRICE_CHANGED. First reload fails with 503 -> confirm stays locked & Retry is offered.
    fireEvent.click(screen.getByRole('button', { name: /Confirm & pay/ }));
    expect(
      await screen.findByText(/Prices changed since this bill was created/),
    ).toBeInTheDocument();
    expect(await screen.findByText('Could not refresh order status')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reload bill to continue/ })).toBeDisabled();
    expect(paymentBodies).toEqual([{ version: 1 }]);

    // 3. Customer clicks Retry -> loads v2 with updated line price 185.000 ₫ and total 245.000 ₫, without auto-retrying payment.
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(screen.getByText('Order v2')).toBeInTheDocument();
    });
    expect(screen.getAllByText(/185\.000\s*₫/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/245\.000\s*₫/).length).toBeGreaterThan(0);
    expect(assignSpy).not.toHaveBeenCalled();
    expect(paymentBodies).toEqual([{ version: 1 }]);

    // 4. Customer reviews updated bill and explicitly confirms again -> sends version: 2 -> opens the payment page.
    const unlockedConfirm = screen.getByRole('button', { name: /Confirm & pay/ });
    expect(unlockedConfirm).toBeEnabled();
    fireEvent.click(unlockedConfirm);
    await waitFor(() => {
      expect(assignSpy).toHaveBeenCalledWith('https://pay.payos.vn/web/price_updated_v2');
    });
    expect(paymentBodies).toEqual([{ version: 1 }, { version: 2 }]);
  });

  it('remembers the order before redirecting to the payment page', async () => {
    const pending = makeCheckout({ status: 'pending', version: 1 });
    const awaiting = makeCheckout({
      status: 'pending_payment',
      version: 2,
      paymentExpiresAt: new Date(Date.now() + 4 * 60_000).toISOString(),
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    });
    let currentBill = pending;
    const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'GET' && url === `/api/v1/orders/${ORDER_ID}`) {
        return Promise.resolve(checkoutSuccess(currentBill));
      }
      if (method === 'POST' && url === `/api/v1/orders/${ORDER_ID}/payment`) {
        currentBill = awaiting;
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              paymentId: 'p1',
              checkoutUrl: 'https://pay.payos.vn/web/fake_1',
              paymentExpiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
            },
            message: 'OK',
            timestamp: new Date().toISOString(),
          }),
        );
      }
      return Promise.reject(new Error(`Unexpected ${method} ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);
    const assignSpy = vi.spyOn(checkoutRedirector, 'assign').mockImplementation(() => {});

    renderCheckout();
    fireEvent.click(await screen.findByRole('button', { name: /Confirm & pay/ }));
    await waitFor(() => {
      expect(assignSpy).toHaveBeenCalledWith('https://pay.payos.vn/web/fake_1');
    });
    expect(window.sessionStorage.getItem('cts.checkout.paymentOrder')).toContain(ORDER_ID);
  });

  it.each(['paid', 'expired', 'cancelled'] as const)(
    'forgets the remembered order once the server reports %s',
    async (status) => {
      const terminal = makeCheckout({ status, version: 2, paymentExpiresAt: null });
      window.sessionStorage.setItem(
        'cts.checkout.paymentOrder',
        JSON.stringify({ orderId: ORDER_ID, savedAt: Date.now() }),
      );
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(() => Promise.resolve(checkoutSuccess(terminal))),
      );

      renderCheckout();
      await waitFor(() => {
        expect(window.sessionStorage.getItem('cts.checkout.paymentOrder')).toBeNull();
      });
    },
  );

  it('makes zero payment requests when reloading with a PayOS return hint', async () => {
    const bill = makeCheckout({
      status: 'pending_payment',
      paymentExpiresAt: new Date(Date.now() + 3 * 60_000).toISOString(),
      expiresAt: new Date(Date.now() + 4 * 60_000).toISOString(),
    });
    const paymentPosts: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string, init?: RequestInit) => {
        const url = String(input);
        if ((init?.method ?? 'GET').toUpperCase() === 'POST' && url.endsWith('/payment')) {
          paymentPosts.push(url);
        }
        return Promise.resolve(checkoutSuccess(bill));
      }),
    );

    renderCheckout(`/checkout/${ORDER_ID}?payment=return`);
    expect(
      await screen.findByRole('heading', { name: 'Complete your payment' }),
    ).toBeInTheDocument();
    expect(paymentPosts).toHaveLength(0);
  });

  it('keeps the bill and status on a transient refetch error and recovers with Try again', async () => {
    const bill = makeCheckout({ status: 'pending', version: 1 });
    let failReads = false;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => {
        if (failReads) {
          return Promise.resolve(
            jsonResponse({ success: false, code: 'SERVICE_UNAVAILABLE', message: 'down' }, 503),
          );
        }
        return Promise.resolve(checkoutSuccess(bill));
      }),
    );

    renderCheckout();
    expect(await screen.findByRole('heading', { name: 'Review your bill' })).toBeInTheDocument();

    // A background revalidation fails: last server data stays, a warning shows instead.
    failReads = true;
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(await screen.findByText('Could not refresh order status')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Review your bill' })).toBeInTheDocument();
    expect(screen.getByText('Stellar Odyssey')).toBeInTheDocument();
    expect(screen.getByText('C8A3B4J5X2')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Payment confirmed' })).not.toBeInTheDocument();

    failReads = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(screen.queryByText('Could not refresh order status')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: 'Review your bill' })).toBeInTheDocument();
  });

  it('shows preparing state, polls at most 12 times, then offers a single manual Check again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const preparing = makeCheckout({ status: 'paid', version: 2 });

    let readCount = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => {
        readCount += 1;
        return Promise.resolve(checkoutSuccess(preparing));
      }),
    );

    renderCheckout();
    expect(
      await screen.findByText('Payment confirmed. Preparing your tickets'),
    ).toBeInTheDocument();

    // The slow notice appears on the first tick after the 12th poll.
    await vi.advanceTimersByTimeAsync(13 * 5_000 + 500);
    expect(await screen.findByText('This is taking longer than usual.')).toBeInTheDocument();
    const readsAfterCap = readCount;

    await vi.advanceTimersByTimeAsync(30_000);
    expect(readCount).toBe(readsAfterCap);

    const readsBeforeClick = readCount;
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await act(async () => {});
    expect(readCount).toBe(readsBeforeClick + 1);
  });

  it('opens ready tickets directly on checkout for both owners', async () => {
    const ready = makeCheckout({ status: 'paid', version: 2 });
    ready.ticketsIssuedAt = new Date().toISOString();
    ready.availableActions = ['view_tickets'];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => Promise.resolve(checkoutSuccess(ready))),
    );

    useSessionMock.mockReturnValue({ user: null, status: 'unauthenticated' });
    const guest = renderCheckout();
    expect(await screen.findByText('Your tickets are ready')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View tickets' })).toHaveAttribute(
      'href',
      `/checkout/${ORDER_ID}#tickets`,
    );
    guest.unmount();

    useSessionMock.mockReturnValue({ user: customerUser, status: 'authenticated' });
    renderCheckout();
    expect(await screen.findByRole('link', { name: 'View tickets' })).toHaveAttribute(
      'href',
      `/checkout/${ORDER_ID}#tickets`,
    );
  });
  it('does not link a paid customer order to tickets before they are issued', async () => {
    const paid = makeCheckout({ status: 'paid', version: 2 });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => Promise.resolve(checkoutSuccess(paid))),
    );
    useSessionMock.mockReturnValue({ user: customerUser, status: 'authenticated' });
    renderCheckout();
    expect(
      await screen.findByText('Payment confirmed. Preparing your tickets'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'View tickets' })).not.toBeInTheDocument();
  });

  it('shows the QR panel without redirecting when confirm returns a qr payload', async () => {
    const bill = makeCheckout();
    const pendingPayment = makeCheckout({
      status: 'pending_payment',
      version: 2,
      paymentExpiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    });
    const qr = {
      format: 'vietqr',
      data: '0002010102123857EMV',
      bankBin: '970422',
      accountNumber: '1234567890',
      accountName: 'CVA CINEMA',
      transferNote: 'DH7890123',
    };
    let confirmed = false;
    const assignSpy = vi.spyOn(checkoutRedirector, 'assign').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          confirmed = true;
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: {
                paymentId: '0194f0c2-8a11-7000-8000-abcdef123456',
                checkoutUrl: 'https://pay.example/p1',
                paymentExpiresAt: pendingPayment.paymentExpiresAt,
                qr,
              },
              message: 'OK',
              timestamp: new Date().toISOString(),
            }),
          );
        }
        return Promise.resolve(checkoutSuccess(confirmed ? pendingPayment : bill));
      }),
    );

    renderCheckout();
    fireEvent.click(await screen.findByRole('button', { name: /Confirm & pay/ }));

    expect(await screen.findByAltText('Payment QR code')).toBeInTheDocument();
    expect(assignSpy).not.toHaveBeenCalled();
    expect(screen.getByText('CVA CINEMA')).toBeInTheDocument();
    expect(screen.getByText('1234567890')).toBeInTheDocument();
    expect(screen.getByText('DH7890123')).toBeInTheDocument();
    // The panel's "Open payment page" replaces the Continue button while the QR is shown.
    expect(screen.queryByRole('button', { name: /Continue to payment/ })).not.toBeInTheDocument();
    expect(
      screen.getByText('Your booking is confirmed automatically once the payment arrives.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open payment page' })).toHaveAttribute(
      'href',
      'https://pay.example/p1',
    );
    // Checkout copy stays provider-neutral.
    expect(screen.queryByText(/PayOS/)).not.toBeInTheDocument();
  });

  it('shows the QR again after reloading a pending_payment order via continue', async () => {
    const pendingPayment = makeCheckout({
      status: 'pending_payment',
      version: 2,
      paymentExpiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    });
    const qr = {
      format: 'url',
      data: 'https://pay.example/p2',
      bankBin: null,
      accountNumber: null,
      accountName: null,
      transferNote: null,
    };
    const assignSpy = vi.spyOn(checkoutRedirector, 'assign').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: {
                paymentId: '0194f0c2-8a11-7000-8000-abcdef123457',
                checkoutUrl: 'https://pay.example/p2',
                paymentExpiresAt: pendingPayment.paymentExpiresAt,
                qr,
              },
              message: 'OK',
              timestamp: new Date().toISOString(),
            }),
          );
        }
        return Promise.resolve(checkoutSuccess(pendingPayment));
      }),
    );

    renderCheckout();
    fireEvent.click(await screen.findByRole('button', { name: /Continue to payment/ }));

    expect(await screen.findByAltText('Payment QR code')).toBeInTheDocument();
    expect(screen.getByText('Scan with your phone to open the payment page')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Continue to payment/ })).not.toBeInTheDocument();
    expect(assignSpy).not.toHaveBeenCalled();
  });

  it('polls an active checkout after reload without a QR or return hint', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const pending = makeCheckout({
      status: 'pending_payment',
      paymentExpiresAt: new Date(Date.now() + 300000).toISOString(),
      expiresAt: new Date(Date.now() + 420000).toISOString(),
    });
    let paid = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        checkoutSuccess(
          paid
            ? {
                ...pending,
                status: 'paid',
                ticketsIssuedAt: new Date().toISOString(),
                availableActions: ['view_tickets'],
              }
            : pending,
        ),
      ),
    );
    renderCheckout();
    await screen.findByRole('button', { name: 'Continue to payment' });
    paid = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5100);
    });
    expect(await screen.findByRole('link', { name: 'View tickets' })).toBeInTheDocument();
  });

  it('keeps polling while the QR panel is shown and lands on paid without user action', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const baseNow = Date.parse('2026-12-20T03:00:00.000Z');
    vi.setSystemTime(baseNow);

    const bill = makeCheckout();
    const pendingPayment = makeCheckout({
      status: 'pending_payment',
      version: 2,
      paymentExpiresAt: new Date(baseNow + 5 * 60_000).toISOString(),
    });
    const paidBill = makeCheckout({ status: 'paid', version: 2 });
    let serverBill = bill;
    let paid = false;
    const qr = {
      format: 'url',
      data: 'https://pay.example/p3',
      bankBin: null,
      accountNumber: null,
      accountName: null,
      transferNote: null,
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          serverBill = pendingPayment;
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: {
                paymentId: '0194f0c2-8a11-7000-8000-abcdef123458',
                checkoutUrl: 'https://pay.example/p3',
                paymentExpiresAt: pendingPayment.paymentExpiresAt,
                qr,
              },
              message: 'OK',
              timestamp: new Date().toISOString(),
            }),
          );
        }
        return Promise.resolve(checkoutSuccess(paid ? paidBill : serverBill));
      }),
    );

    renderCheckout();
    fireEvent.click(await screen.findByRole('button', { name: /Confirm & pay/ }));
    expect(await screen.findByAltText('Payment QR code')).toBeInTheDocument();

    // Server reports paid; the next poll picks it up on its own.
    paid = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_100);
    });
    expect(await screen.findByRole('heading', { name: 'Payment confirmed' })).toBeInTheDocument();
  });

  it('shows no QR and no redirect when the refresh after confirm lands on paid', async () => {
    const bill = makeCheckout();
    const paidBill = makeCheckout({ status: 'paid', version: 2 });
    let confirmed = false;
    const assignSpy = vi.spyOn(checkoutRedirector, 'assign').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          confirmed = true;
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: {
                paymentId: '0194f0c2-8a11-7000-8000-abcdef123459',
                checkoutUrl: 'https://pay.example/p4',
                paymentExpiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
                qr: {
                  format: 'url',
                  data: 'https://pay.example/p4',
                  bankBin: null,
                  accountNumber: null,
                  accountName: null,
                  transferNote: null,
                },
              },
              message: 'OK',
              timestamp: new Date().toISOString(),
            }),
          );
        }
        return Promise.resolve(checkoutSuccess(confirmed ? paidBill : bill));
      }),
    );

    renderCheckout();
    fireEvent.click(await screen.findByRole('button', { name: /Confirm & pay/ }));

    expect(await screen.findByRole('heading', { name: 'Payment confirmed' })).toBeInTheDocument();
    expect(screen.queryByAltText('Payment QR code')).not.toBeInTheDocument();
    expect(assignSpy).not.toHaveBeenCalled();
  });

  it('shows no QR when the returned checkoutExpiresAt is already past', async () => {
    const bill = makeCheckout();
    const pendingPayment = makeCheckout({
      status: 'pending_payment',
      version: 2,
      paymentExpiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    });
    let confirmed = false;
    const assignSpy = vi.spyOn(checkoutRedirector, 'assign').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          confirmed = true;
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: {
                paymentId: '0194f0c2-8a11-7000-8000-abcdef123460',
                checkoutUrl: 'https://pay.example/p5',
                paymentExpiresAt: pendingPayment.paymentExpiresAt,
                checkoutExpiresAt: new Date(0).toISOString(),
                qr: {
                  format: 'url',
                  data: 'https://pay.example/p5',
                  bankBin: null,
                  accountNumber: null,
                  accountName: null,
                  transferNote: null,
                },
              },
              message: 'OK',
              timestamp: new Date().toISOString(),
            }),
          );
        }
        return Promise.resolve(checkoutSuccess(confirmed ? pendingPayment : bill));
      }),
    );

    renderCheckout();
    fireEvent.click(await screen.findByRole('button', { name: /Confirm & pay/ }));

    expect(
      await screen.findByText(
        'This payment link has expired. Refresh your order to check its status.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByAltText('Payment QR code')).not.toBeInTheDocument();
    expect(assignSpy).not.toHaveBeenCalled();
  });

  it.each([
    { checkoutMs: 3_000, paymentMs: 300_000 },
    { checkoutMs: 63_000, paymentMs: 3_000 },
  ])(
    'expires the QR and link at the earlier deadline (checkout $checkoutMs, payment $paymentMs)',
    async ({ checkoutMs, paymentMs }) => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const baseNow = Date.parse('2026-12-20T03:00:00.000Z');
      vi.setSystemTime(baseNow);

      const bill = makeCheckout();
      const pendingPayment = makeCheckout({
        status: 'pending_payment',
        version: 2,
        paymentExpiresAt: new Date(baseNow + 5 * 60_000).toISOString(),
      });
      let confirmed = false;
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation((input: string, init?: RequestInit) => {
          if (init?.method === 'POST') {
            confirmed = true;
            return Promise.resolve(
              jsonResponse({
                success: true,
                data: {
                  paymentId: '0194f0c2-8a11-7000-8000-abcdef123461',
                  checkoutUrl: 'https://pay.example/p6',
                  paymentExpiresAt: new Date(baseNow + paymentMs).toISOString(),
                  checkoutExpiresAt: new Date(baseNow + checkoutMs).toISOString(),
                  qr: {
                    format: 'url',
                    data: 'https://pay.example/p6',
                    bankBin: null,
                    accountNumber: null,
                    accountName: null,
                    transferNote: null,
                  },
                },
                message: 'OK',
                timestamp: new Date().toISOString(),
              }),
            );
          }
          return Promise.resolve(checkoutSuccess(confirmed ? pendingPayment : bill));
        }),
      );

      renderCheckout();
      fireEvent.click(await screen.findByRole('button', { name: /Confirm & pay/ }));
      expect(await screen.findByAltText('Payment QR code')).toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_500);
      });
      expect(await screen.findByText('This QR has expired')).toBeInTheDocument();
      expect(screen.queryByAltText('Payment QR code')).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Open payment page' })).not.toBeInTheDocument();
    },
  );

  it('displays refundable cancellation policy in Vietnam time before the pay button', async () => {
    const bill = makeCheckout({
      cancellationPolicy: {
        refundable: true,
        deadline: '2026-12-25T13:00:00.000Z',
        refundPercent: 80,
        refundAmount: 184000,
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => checkoutSuccess(bill)),
    );

    renderCheckout();
    const policyBox = await screen.findByLabelText('Cancellation policy');
    expect(policyBox).toHaveTextContent('25/12/2026 20:00');
    expect(policyBox).toHaveTextContent('80% refund');
    expect(policyBox).toHaveTextContent(/184\.000/);
  });

  it('displays non-refundable cancellation policy when under 24 hours before showtime', async () => {
    const bill = makeCheckout({
      cancellationPolicy: {
        refundable: false,
        deadline: null,
        refundPercent: null,
        refundAmount: null,
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => checkoutSuccess(bill)),
    );

    renderCheckout();
    const policyBox = await screen.findByLabelText('Cancellation policy');
    expect(policyBox).toHaveTextContent(/cannot be cancelled or refunded after payment/i);
  });

  it('cancels a pending_payment order only after 204, locks button while pending, and ignores repeat clicks', async () => {
    const now = Date.now();
    const active = makeCheckout({
      status: 'pending_payment',
      version: 2,
      paymentExpiresAt: new Date(now + 4 * 60_000).toISOString(),
      expiresAt: new Date(now + 6 * 60_000).toISOString(),
    });
    const cancelled = makeCheckout({ status: 'cancelled', version: 3 });

    let resolveDelete!: (res: Response) => void;
    let deleteCalls = 0;
    let isCancelled = false;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        if (init?.method === 'DELETE') {
          deleteCalls += 1;
          return new Promise<Response>((res) => {
            resolveDelete = res;
          });
        }
        return Promise.resolve(checkoutSuccess(isCancelled ? cancelled : active));
      }),
    );

    renderCheckout();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel order' }));

    const dialog = await screen.findByRole('dialog');
    const confirmBtn = within(dialog).getByRole('button', { name: 'Cancel order' });
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(deleteCalls).toBe(1));
    expect(within(dialog).getByRole('button', { name: /Cancelling/ })).toBeDisabled();
    expect(screen.queryByRole('heading', { name: 'Order cancelled' })).not.toBeInTheDocument();

    isCancelled = true;
    resolveDelete(new Response(null, { status: 204 }));

    expect(await screen.findByRole('heading', { name: 'Order cancelled' })).toBeInTheDocument();
  });

  it('reloads the order and opens tickets on 409 ORDER.ALREADY_PAID during cancel', async () => {
    const now = Date.now();
    const active = makeCheckout({
      status: 'pending_payment',
      version: 2,
      paymentExpiresAt: new Date(now + 4 * 60_000).toISOString(),
      expiresAt: new Date(now + 6 * 60_000).toISOString(),
    });
    const paid = makeCheckout({
      status: 'paid',
      version: 3,
      ticketsIssuedAt: new Date(now).toISOString(),
      availableActions: ['view_tickets'],
    });

    let becamePaid = false;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (init?.method === 'DELETE') {
          becamePaid = true;
          return Promise.resolve(
            jsonResponse(
              { success: false, code: 'ORDER.ALREADY_PAID', message: 'Already paid' },
              409,
            ),
          );
        }
        if (url.endsWith('/tickets')) {
          return Promise.resolve(
            jsonResponse({
              success: true,
              message: 'OK',
              timestamp: new Date().toISOString(),
              data: {
                bookingCode: paid.bookingCode,
                screening: paid.screening,
                tickets: [],
              },
            }),
          );
        }
        return Promise.resolve(checkoutSuccess(becamePaid ? paid : active));
      }),
    );

    const { router } = renderCheckout();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel order' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel order' }));

    expect(await screen.findByRole('heading', { name: 'Payment confirmed' })).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.hash).toBe('#tickets'));
  });

  it('keeps checkout open on 503 ORDER.CANCEL_UNCONFIRMED and enforces Retry-After cooldown', async () => {
    const baseNow = Date.parse('2026-12-26T10:00:00.000Z');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(baseNow);

    const active = makeCheckout({
      status: 'pending_payment',
      version: 2,
      paymentExpiresAt: new Date(baseNow + 4 * 60_000).toISOString(),
      expiresAt: new Date(baseNow + 6 * 60_000).toISOString(),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        if (init?.method === 'DELETE') {
          return Promise.resolve(
            jsonResponse(
              {
                success: false,
                code: 'ORDER.CANCEL_UNCONFIRMED',
                message: 'Gateway did not respond',
              },
              503,
              { 'Retry-After': '5' },
            ),
          );
        }
        return Promise.resolve(checkoutSuccess(active));
      }),
    );

    renderCheckout();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel order' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel order' }));

    expect(await screen.findByText(/has not confirmed the cancellation/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Complete your payment' })).toBeInTheDocument();
    const cooldownBtn = screen.getByRole('button', { name: /Try cancelling again in 5s/ });
    expect(cooldownBtn).toBeDisabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6_000);
    });
    expect(await screen.findByRole('button', { name: 'Cancel order' })).toBeEnabled();
  });

  it('waits for the order to turn paid when only the gateway has the money, then opens tickets', async () => {
    const now = Date.now();
    const active = makeCheckout({
      status: 'pending_payment',
      version: 2,
      paymentExpiresAt: new Date(now + 4 * 60_000).toISOString(),
      expiresAt: new Date(now + 6 * 60_000).toISOString(),
    });
    const paid = makeCheckout({
      status: 'paid',
      version: 3,
      ticketsIssuedAt: new Date(now).toISOString(),
      availableActions: ['view_tickets'],
    });
    let isPaid = false;
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        return Promise.resolve(
          jsonResponse({ success: false, code: 'ORDER.ALREADY_PAID', message: 'Paid' }, 409),
        );
      }
      if (url.endsWith('/tickets')) return new Promise<Response>(() => {});
      return Promise.resolve(checkoutSuccess(isPaid ? paid : active));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCheckout();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel order' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel order' }));

    expect(await screen.findByText('Verification ends in')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Continue to payment/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cancel order/ })).not.toBeInTheDocument();

    isPaid = true;
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(await screen.findByRole('heading', { name: 'Payment confirmed' })).toBeInTheDocument();
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([url]) => url.endsWith('/tickets'))).toBe(true),
    );
  });

  it('drops the unconfirmed cancel message once the order is paid', async () => {
    const now = Date.now();
    const active = makeCheckout({
      status: 'pending_payment',
      version: 2,
      paymentExpiresAt: new Date(now + 4 * 60_000).toISOString(),
      expiresAt: new Date(now + 6 * 60_000).toISOString(),
    });
    let current = active;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) =>
        Promise.resolve(
          init?.method === 'DELETE'
            ? jsonResponse(
                { success: false, code: 'ORDER.CANCEL_UNCONFIRMED', message: 'No answer' },
                503,
                { 'Retry-After': '5' },
              )
            : checkoutSuccess(current),
        ),
      ),
    );

    renderCheckout();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel order' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel order' }));
    expect(await screen.findByText(/has not confirmed the cancellation/)).toBeInTheDocument();

    current = makeCheckout({ status: 'paid', version: 3 });
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(await screen.findByRole('heading', { name: 'Payment confirmed' })).toBeInTheDocument();
    expect(screen.queryByText(/has not confirmed the cancellation/)).not.toBeInTheDocument();
  });

  it('reloads the latest bill on 409 ORDER.VERSION_CONFLICT during cancel', async () => {
    const now = Date.now();
    const activeV2 = makeCheckout({
      status: 'pending_payment',
      version: 2,
      paymentExpiresAt: new Date(now + 4 * 60_000).toISOString(),
      expiresAt: new Date(now + 6 * 60_000).toISOString(),
    });
    const activeV3 = makeCheckout({
      ...activeV2,
      version: 3,
    });

    let bumped = false;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        if (init?.method === 'DELETE') {
          bumped = true;
          return Promise.resolve(
            jsonResponse(
              { success: false, code: 'ORDER.VERSION_CONFLICT', message: 'Stale version' },
              409,
            ),
          );
        }
        return Promise.resolve(checkoutSuccess(bumped ? activeV3 : activeV2));
      }),
    );

    renderCheckout();
    expect(await screen.findByText('Order v2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel order' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel order' }));

    expect(await screen.findByText('Order v3')).toBeInTheDocument();
  });

  it('tells customers QR tickets let them enter directly instead of picking up tickets at the counter', async () => {
    const paidFallback = makeCheckout({
      status: 'paid',
      version: 3,
      ticketsIssuedAt: '2026-12-26T10:00:00.000Z',
      availableActions: [],
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => checkoutSuccess(paidFallback)),
    );

    renderCheckout();
    expect(await screen.findByText(/head straight to the screening room/i)).toBeInTheDocument();
    expect(screen.queryByText(/collect your tickets/i)).not.toBeInTheDocument();
  });
});

it('shows the bill, hold time and refund terms in Vietnamese', async () => {
  await setAppLanguage('vi');
  const bill = makeCheckout({
    cancellationPolicy: {
      refundable: true,
      deadline: '2026-12-19T12:00:00.000Z',
      refundPercent: 80,
      refundAmount: 168000,
    },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => checkoutSuccess(bill)),
  );
  renderCheckout();
  expect(await screen.findByRole('heading', { name: 'Kiểm tra hóa đơn' })).toBeInTheDocument();
  expect(screen.getByText('Đang giữ ghế')).toBeInTheDocument();
  expect(screen.getByRole('timer')).toHaveAccessibleName(/^Thời gian giữ ghế còn 0[34]:/);
  expect(screen.getByRole('region', { name: 'Chính sách hủy vé' })).toHaveTextContent(
    /Hủy trước 19\/12\/2026 19:00 \(giờ Việt Nam\) để được hoàn 80% \(168.000\s₫\)/,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Hủy đơn' }));
  expect(await screen.findByRole('button', { name: 'Giữ đơn' })).toBeInTheDocument();
});
