import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { readRunState, trackOrder } from './support/run-state';

interface Inventory {
  seats: { seatCode: string; status: string; availability: string }[];
}
interface CheckoutData {
  orderId: string;
  status: string;
  version: number;
  expiresAt: string;
}
interface Envelope<T> {
  success: boolean;
  data: T;
}

let state: ReturnType<typeof readRunState>;

async function inventory(request: BrowserContext['request']) {
  const res = await request.get(`/api/v1/catalog/showtimes/${state.showtimeId}/seats`);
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

/** Creates a one-seat order as a fresh guest and lands on the bill. */
async function createOrder(page: Page, context: BrowserContext) {
  const inv = await inventory(context.request);
  const seat = inv.seats.find((s) => s.status === 'active' && s.availability === 'available');
  if (!seat) throw new Error('No available seat for the expiry order');
  await page.goto(`/showtimes/${state.showtimeId}/seats`);
  await page.getByRole('button', { name: new RegExp(`^Seat ${seat.seatCode},`) }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Full name').fill('E2E Guest');
  await page.getByLabel('Email').fill('e2e-expiry@example.com');
  await page.getByRole('button', { name: 'Create order' }).click();
  await expect(page).toHaveURL(/\/checkout\//);
  return seat.seatCode;
}

test.describe('guest booking expiry', () => {
  test.beforeAll(() => {
    state = readRunState();
  });
  test('real expiry: the bill lapses once the server deadline passes @slow', async ({
    page,
    context,
  }) => {
    test.skip(
      process.env.E2E_SLOW !== '1',
      'waits for the real bill deadline; run with E2E_SLOW=1',
    );
    test.setTimeout(8 * 60_000);

    const seatCode = await createOrder(page, context);
    const orderId = page.url().split('/checkout/')[1]!;
    const order = await checkoutApi(context, orderId);
    await track(context, order);

    // Wait out the real deadline (capped at ~5 minutes by the order policy).
    const waitMs = Date.parse(order.expiresAt) - Date.now() + 5_000;
    expect(waitMs).toBeLessThan(6 * 60_000);
    if (waitMs > 0) await page.waitForTimeout(waitMs);

    await page.reload();
    await expect(page.getByText(/Reservation expired at/)).toBeVisible();
    const after = await checkoutApi(context, orderId);
    expect(['expired', 'pending']).toContain(after.status);

    const inv = await inventory(context.request);
    expect(inv.seats.find((s) => s.seatCode === seatCode)?.availability).toBe('available');
  });

  test('clock-mocked expiry: bill UI after jumping past the deadline', async ({
    page,
    context,
  }) => {
    await createOrder(page, context);
    const orderId = page.url().split('/checkout/')[1]!;
    const order = await checkoutApi(context, orderId);
    await track(context, order);

    // This test only fast-forwards the browser clock; the server is untouched.
    await page.clock.install();
    await page.clock.setSystemTime(Date.parse(order.expiresAt) + 60_000);
    await page.reload();
    await expect(page.getByText(/Reservation expired at/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Confirm & pay with PayOS' })).toHaveCount(0);
  });
});
