import { confirmViaUi } from './support/checkout';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { closeSalesSoon, enterReconciliationMinute, passExpiresAt, requireDb } from './support/db';
import { e2eEnv } from './support/env';
import { resetOrderRateLimits } from './support/redis';
import { readRunState, trackOrder, type RunState } from './support/run-state';

interface InventorySeat {
  id: string;
  seatCode: string;
  status: string;
  availability: string;
}
interface Inventory {
  seats: InventorySeat[];
}
interface CheckoutData {
  orderId: string;
  status: string;
  version: number;
  expiresAt: string;
  paymentExpiresAt: string | null;
}
interface Envelope<T> {
  success: boolean;
  data: T;
}
interface ErrorEnvelope {
  success: false;
  code: string;
  errors?: { resourceId?: string }[];
}

const env = e2eEnv();
let state: RunState;

async function inventory(request: BrowserContext['request'], showtimeId: string) {
  const res = await request.get(`/api/v1/catalog/showtimes/${showtimeId}/seats`);
  return ((await res.json()) as Envelope<Inventory>).data;
}

async function checkoutApi(context: BrowserContext, orderId: string) {
  const res = await context.request.get(`/api/v1/orders/${orderId}`);
  return ((await res.json()) as Envelope<CheckoutData>).data;
}

async function track(context: BrowserContext, order: CheckoutData) {
  const cookie = (await context.cookies()).find((c) => c.name === 'guest_session');
  if (!cookie) throw new Error('guest_session cookie missing');
  trackOrder({ ...order, cookieName: cookie.name, cookieValue: cookie.value });
}

/** Available seats on a showtime, picked so Continue actually turns on. */
async function selectSeats(page: Page, context: BrowserContext, showtimeId: string, count: number) {
  const inv = await inventory(context.request, showtimeId);
  const candidates = inv.seats.filter(
    (s) => s.status === 'active' && s.availability === 'available',
  );
  const continueBtn = page.getByRole('button', { name: 'Continue', exact: true });
  const picked: InventorySeat[] = [];
  for (const seat of candidates) {
    const btn = page.getByRole('button', { name: new RegExp(`^Seat ${seat.seatCode},`) });
    if ((await btn.getAttribute('aria-disabled')) !== 'false') continue;
    if ((await btn.getAttribute('aria-pressed')) === 'true') continue;
    await btn.click();
    if ((await btn.getAttribute('aria-pressed')) !== 'true') continue;
    picked.push(seat);
    if (picked.length === count) {
      const ok = await expect
        .poll(() => continueBtn.isEnabled(), { timeout: 3_000 })
        .toBe(true)
        .then(
          () => true,
          () => false,
        );
      if (ok) return picked;
      await btn.click();
      await expect(btn).toHaveAttribute('aria-pressed', 'false');
      picked.pop();
    }
  }
  throw new Error(`Could not pick ${count} seats on ${showtimeId}`);
}

/** Creates a one-seat order on a showtime as a fresh guest and lands on the bill. */
async function createOrder(page: Page, context: BrowserContext, showtimeId: string) {
  await page.goto(`/showtimes/${showtimeId}/seats`);
  const seats = await selectSeats(page, context, showtimeId, 1);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Full name').fill('E2E Guest');
  await page.getByLabel('Email').fill('e2e-expiry@example.com');
  const created = page.waitForResponse(
    (r) => /\/api\/v1\/orders$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Create order' }).click();
  const body = (await (await created).json()) as Envelope<CheckoutData>;
  await expect(page).toHaveURL(/\/checkout\//);
  return { seat: seats[0]!, order: body.data };
}

test.describe('guest booking expiry', () => {
  test.beforeAll(() => {
    state = readRunState();
  });
  test.beforeEach(async () => {
    await resetOrderRateLimits();
  });

  test('[db fixture] sales close caps the bill and payment deadlines', async ({
    page,
    context,
  }, testInfo) => {
    requireDb(testInfo);
    if (!state.capShowtimeId) throw new Error('Seed did not create the cap showtime');
    const salesCloseAt = await closeSalesSoon(state.capShowtimeId);

    const { order } = await createOrder(page, context, state.capShowtimeId);
    await track(context, order);
    const salesCloseMs = Date.parse(salesCloseAt);
    expect(Date.parse(order.expiresAt)).toBe(salesCloseMs);
    expect(salesCloseMs).toBeLessThan(Date.now() + 4 * 60_000);

    const payment = await confirmViaUi(page, order.orderId);
    expect(Date.parse(payment.paymentExpiresAt)).toBe(salesCloseMs);
    const confirmed = await checkoutApi(context, order.orderId);
    expect(confirmed.status).toBe('pending_payment');
    expect(Date.parse(confirmed.expiresAt)).toBe(salesCloseMs + 60_000);
    await track(context, confirmed);
  });

  test('[db fixture] reconciliation minute holds seats until the hold expires', async ({
    page,
    context,
    browser,
  }, testInfo) => {
    requireDb(testInfo);

    const { seat, order } = await createOrder(page, context, state.showtimeId);
    await track(context, order);
    await confirmViaUi(page, order.orderId);

    // Move the server-side clock so paymentExpiresAt just passed.
    await enterReconciliationMinute(order.orderId);
    const during = await checkoutApi(context, order.orderId);
    expect(during.status).toBe('pending_payment');

    // Guest B cannot take A's seat while the reconciliation hold lasts.
    const ctxB = await browser.newContext({ baseURL: env.baseUrl });
    try {
      const session = await ctxB.request.post('/api/v1/orders/guest-session', {
        headers: { Origin: env.baseUrl },
      });
      expect(session.ok(), 'guest session for guest B must be created').toBeTruthy();
      const blocked = await ctxB.request.post('/api/v1/orders', {
        headers: { Origin: env.baseUrl, 'Idempotency-Key': crypto.randomUUID() },
        data: {
          showtimeId: state.showtimeId,
          seatIds: [seat.id],
          concessions: [],
          contact: { name: 'E2E Guest B', email: 'e2e-guest-b@example.com' },
        },
      });
      expect(blocked.status()).toBe(409);
      const blockedBody = (await blocked.json()) as ErrorEnvelope;
      expect(blockedBody.errors?.map((e) => e.resourceId)).toContain(seat.id);

      // A's retry of the payment link is rejected inside the reconciliation minute.
      const retried = await context.request.post(`/api/v1/orders/${order.orderId}/payment`, {
        headers: { Origin: env.baseUrl },
        data: { version: during.version },
      });
      expect(retried.status()).toBe(409);
      expect(((await retried.json()) as ErrorEnvelope).code).toBe('ORDER.PAYMENT_EXPIRED');

      // Past expiresAt the order is expired and the seat is free again.
      await passExpiresAt(order.orderId);
      const lapsed = await checkoutApi(context, order.orderId);
      expect(lapsed.status).toBe('expired');

      const freed = await ctxB.request.post('/api/v1/orders', {
        headers: { Origin: env.baseUrl, 'Idempotency-Key': crypto.randomUUID() },
        data: {
          showtimeId: state.showtimeId,
          seatIds: [seat.id],
          concessions: [],
          contact: { name: 'E2E Guest B', email: 'e2e-guest-b@example.com' },
        },
      });
      expect(freed.status()).toBe(201);
      const freedBody = (await freed.json()) as Envelope<CheckoutData>;
      await track(ctxB, freedBody.data);
    } finally {
      await ctxB.close();
    }
  });

  test('[db fixture] suppresses a late redirect after the hold enters reconciliation', async ({
    page,
    context,
  }, testInfo) => {
    requireDb(testInfo);
    const { order } = await createOrder(page, context, state.showtimeId);
    await track(context, order);
    const navigations: string[] = [];
    await page.route('**/api/v1/mock/payments/*', (route) => {
      navigations.push(route.request().url());
      return route.abort();
    });
    await page.route('**/api/v1/orders/' + order.orderId + '/payment', async (route) => {
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      await enterReconciliationMinute(order.orderId);
      await route.fulfill({ response });
    });
    await page.getByRole('button', { name: 'Confirm & pay with PayOS' }).click();
    await expect(page.getByRole('heading', { name: 'Verifying your payment' })).toBeVisible();
    expect(navigations).toHaveLength(0);
    await passExpiresAt(order.orderId);
  });

  test('[real server time] the bill lapses once the deadline passes @slow', async ({
    page,
    context,
  }) => {
    test.skip(
      process.env.E2E_SLOW !== '1',
      'waits for the real bill deadline; run with E2E_SLOW=1',
    );
    test.setTimeout(8 * 60_000);

    const { seat, order } = await createOrder(page, context, state.showtimeId);
    await track(context, order);

    // Use a screening whose sales window does not shorten the four-minute hold.
    const waitMs = Date.parse(order.expiresAt) - Date.now() + 5_000;
    expect(waitMs).toBeGreaterThan(3.5 * 60_000);
    expect(waitMs).toBeLessThanOrEqual(4 * 60_000 + 5_000);
    // Browser timers and the database clock may advance at slightly different rates.
    await expect
      .poll(async () => (await checkoutApi(context, order.orderId)).status, {
        intervals: [Math.max(0, waitMs - 10000), 1000],
        timeout: waitMs + 45000,
      })
      .toBe('expired');

    await page.reload();
    await expect(page.getByText(/Reservation expired at/)).toBeVisible();
    const after = await checkoutApi(context, order.orderId);
    expect(after.status).toBe('expired');

    const inv = await inventory(context.request, state.showtimeId);
    expect(inv.seats.find((s) => s.seatCode === seat.seatCode)?.availability).toBe('available');
  });

  test('[browser clock mock] a fast browser clock cannot expire a live bill on reload', async ({
    page,
    context,
  }) => {
    const { order } = await createOrder(page, context, state.showtimeId);
    await track(context, order);

    // Only the browser is ahead. The database still holds the seats.
    await page.clock.install();
    await page.clock.setSystemTime(Date.parse(order.expiresAt) + 60_000);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Review your bill' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Confirm & pay with PayOS' })).toBeEnabled();
    await confirmViaUi(page, order.orderId);
    await track(context, await checkoutApi(context, order.orderId));
  });
});
