import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { e2eEnv } from './support/env';
import { readRunState, trackOrder, type RunState } from './support/run-state';

interface InventorySeat {
  id: string;
  x: number;
  width: number;
  seatCode: string;
  rowLabel: string;
  seatTypeCode: string;
  status: string;
  availability: string;
}
interface Inventory {
  seats: InventorySeat[];
}
interface CheckoutData {
  orderId: string;
  bookingCode: string;
  status: string;
  version: number;
  expiresAt: string;
  paymentExpiresAt: string | null;
  totalAmount: number;
  items: { kind: string; label: string; quantity: number; lineAmount: number }[];
}
interface Envelope<T> {
  success: boolean;
  data: T;
}

const env = e2eEnv();
let state: RunState;

function seatButton(page: Page, code: string) {
  return page.getByRole('button', { name: new RegExp(`^Seat ${code},`) });
}

async function inventory(request: BrowserContext['request'], showtimeId: string) {
  const res = await request.get(`/api/v1/catalog/showtimes/${showtimeId}/seats`);
  const body = (await res.json()) as Envelope<Inventory>;
  return body.data;
}

async function availableSeats(request: BrowserContext['request'], showtimeId: string) {
  const inv = await inventory(request, showtimeId);
  return inv.seats.filter((s) => s.status === 'active' && s.availability === 'available');
}

async function checkoutApi(context: BrowserContext, orderId: string) {
  const res = await context.request.get(`/api/v1/orders/${orderId}`);
  const body = (await res.json()) as Envelope<CheckoutData>;
  return body.data;
}

/** Remember the order so global teardown can release it even if the test fails. */
async function trackCreatedOrder(context: BrowserContext, order: CheckoutData) {
  const cookie = (await context.cookies()).find((c) => c.name === 'guest_session');
  if (!cookie) throw new Error('guest_session cookie missing after order creation');
  trackOrder({
    orderId: order.orderId,
    version: order.version,
    expiresAt: order.expiresAt,
    cookieName: cookie.name,
    cookieValue: cookie.value,
  });
}

/** Catalog → showtime → seat selection. Leaves the page on the seat map. */
async function openSeatMap(page: Page, run: RunState) {
  await page.goto(`/showtimes?date=${run.showDate}`);
  await page
    .getByRole('link', { name: new RegExp(`Book ${run.startTimeLabel}, ${run.roomName}`) })
    .click();
  await expect(page).toHaveURL(new RegExp(`/showtimes/${run.showtimeId}/seats`));
  await expect(page.getByRole('button', { name: /^Seat / }).first()).toBeVisible();
}

/** Click a seat, retrying once if the press does not register. */
async function pressSeat(page: Page, code: string): Promise<boolean> {
  const btn = seatButton(page, code);
  await expect(btn).toHaveAttribute('aria-disabled', 'false');
  for (let i = 0; i < 3; i++) {
    await btn.click();
    const pressed = await expect
      .poll(() => btn.getAttribute('aria-pressed'), { timeout: 1_500 })
      .toBe('true')
      .then(
        () => true,
        () => false,
      );
    if (pressed) return true;
  }
  return false;
}

/** Deselect a seat, retrying when the press does not register. */
async function unpressSeat(page: Page, code: string): Promise<boolean> {
  const btn = seatButton(page, code);
  await expect(btn).toHaveAttribute('aria-disabled', 'false');
  for (let i = 0; i < 3; i++) {
    await btn.click();
    const released = await expect
      .poll(() => btn.getAttribute('aria-pressed'), { timeout: 1_500 })
      .toBe('false')
      .then(
        () => true,
        () => false,
      );
    if (released) return true;
  }
  return false;
}

/**
 * Pick `count` available seats that pass the orphan-seat rule: if selecting a
 * candidate leaves Continue disabled, deselect it and try the next one.
 */
async function pickWorkingSeats(page: Page, context: BrowserContext, count: number) {
  const candidates = await availableSeats(context.request, state.showtimeId);
  if (candidates.length < count) throw new Error(`Only ${candidates.length} seats available`);
  const continueBtn = page.getByRole('button', { name: 'Continue', exact: true });
  const picked: InventorySeat[] = [];
  for (const seat of candidates) {
    // Skip seats already selected — pressing them would toggle them off.
    if ((await seatButton(page, seat.seatCode).getAttribute('aria-pressed')) === 'true') continue;
    if (!(await pressSeat(page, seat.seatCode))) continue;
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
      await seatButton(page, seat.seatCode).click();
      await expect(seatButton(page, seat.seatCode)).toHaveAttribute('aria-pressed', 'false');
      picked.pop();
    }
  }
  throw new Error(`Could not pick ${count} seats without an orphan violation`);
}

/**
 * Two seats heading two distinct free runs of >= 3 seats each. Selecting either
 * leaves a run of >= 2, so a guest taking the first one alone cannot trip the
 * orphan-seat rule — deterministic input for the seat-conflict test.
 */
async function conflictSeats(
  request: BrowserContext['request'],
  showtimeId: string,
): Promise<InventorySeat[] | null> {
  const inv = await inventory(request, showtimeId);
  const byRow = new Map<string, InventorySeat[]>();
  for (const seat of inv.seats) {
    if (seat.status !== 'active' || seat.availability !== 'available') continue;
    byRow.set(seat.rowLabel, [...(byRow.get(seat.rowLabel) ?? []), seat]);
  }
  const heads: InventorySeat[] = [];
  for (const row of byRow.values()) {
    row.sort((a, b) => a.x - b.x);
    let run: InventorySeat[] = [];
    const flush = () => {
      if (run.length >= 3) heads.push(run[0]!);
      run = [];
    };
    for (const seat of row) {
      const prev = run[run.length - 1];
      if (prev && prev.x + prev.width !== seat.x) flush();
      run.push(seat);
    }
    flush();
  }
  return heads.length >= 2 ? [heads[0]!, heads[1]!] : null;
}

/** Seat map → Continue → wizard (concessions + contact). */
async function continueToWizard(page: Page) {
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page).toHaveURL(/\/concessions/);
}

async function fillContact(page: Page, name: string, email: string) {
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Email').fill(email);
}

async function submitCreateOrder(page: Page): Promise<CheckoutData> {
  const created = page.waitForResponse(
    (r) => /\/api\/v1\/orders$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Create order' }).click();
  const body = (await (await created).json()) as Envelope<CheckoutData>;
  await expect(page).toHaveURL(/\/checkout\//);
  return body.data;
}

test.describe('guest booking smoke', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(() => {
    state = readRunState();
  });

  test('guest books seats and one concession through to the bill', async ({ page, context }) => {
    await openSeatMap(page, state);
    await pickWorkingSeats(page, context, 2);
    await continueToWizard(page);

    if (state.concessionName) {
      await page.getByRole('button', { name: `Add one ${state.concessionName}` }).click();
    }
    await fillContact(page, 'E2E Guest', 'e2e-guest@example.com');
    const receipt = await submitCreateOrder(page);
    await trackCreatedOrder(context, receipt);

    const order = await checkoutApi(context, receipt.orderId);
    expect(order.status).toBe('pending');
    const lineTotal = order.items.reduce((sum, i) => sum + i.lineAmount, 0);
    expect(order.totalAmount).toBe(lineTotal);
    expect(order.items.filter((i) => i.kind === 'seat')).toHaveLength(2);

    await expect(page.getByText(order.bookingCode)).toBeVisible();
    await expect(page.locator('[aria-label^="Hold expires in"]')).toBeVisible();

    await page.reload();
    await expect(page.getByText(order.bookingCode)).toBeVisible();
    const afterReload = await checkoutApi(context, receipt.orderId);
    expect(afterReload.status).toBe('pending');
  });

  test('guest books seats without concessions', async ({ page, context }) => {
    await openSeatMap(page, state);
    await pickWorkingSeats(page, context, 1);
    await continueToWizard(page);
    await fillContact(page, 'E2E Guest', 'e2e-guest@example.com');
    const receipt = await submitCreateOrder(page);
    await trackCreatedOrder(context, receipt);

    const order = await checkoutApi(context, receipt.orderId);
    expect(order.items.filter((i) => i.kind === 'concession')).toHaveLength(0);
  });

  test('editing the order frees the dropped seat and keeps the deadline', async ({
    page,
    context,
  }) => {
    await openSeatMap(page, state);
    const seats = await pickWorkingSeats(page, context, 2);
    await continueToWizard(page);
    await fillContact(page, 'E2E Guest', 'e2e-guest@example.com');
    const receipt = await submitCreateOrder(page);
    const before = await checkoutApi(context, receipt.orderId);

    await page.getByRole('link', { name: 'Edit selection' }).click();
    await expect(page).toHaveURL(/\/seats\?orderId=/);

    // Drop one seat, keep the other. Releasing a seat can orphan it when the
    // neighbours are held — restore it and try the other pick, or fall back to
    // replacing the pair with one different seat.
    const continueBtn = page.getByRole('button', { name: 'Continue', exact: true });
    const enabled = () =>
      expect
        .poll(() => continueBtn.isEnabled(), { timeout: 3_000 })
        .toBe(true)
        .then(
          () => true,
          () => false,
        );
    let dropped: InventorySeat | null = null;
    for (const seat of [seats[1]!, seats[0]!]) {
      if (!(await unpressSeat(page, seat.seatCode))) continue;
      if (await enabled()) {
        dropped = seat;
        break;
      }
      await pressSeat(page, seat.seatCode);
    }
    if (!dropped) {
      dropped = seats[0]!;
      await unpressSeat(page, seats[1]!.seatCode);
      await unpressSeat(page, seats[0]!.seatCode);
      await pickWorkingSeats(page, context, 1);
    }
    await expect(continueBtn).toBeEnabled();
    await continueToWizard(page);
    const saved = page.waitForResponse(
      (r) => r.request().method() === 'PATCH' && r.url().includes(`/orders/${receipt.orderId}`),
    );
    await page.getByRole('button', { name: 'Save changes' }).click();
    await saved;
    await expect(page).toHaveURL(/\/checkout\//);

    const after = await checkoutApi(context, receipt.orderId);
    expect(after.expiresAt).toBe(before.expiresAt);
    expect(after.items.filter((i) => i.kind === 'seat')).toHaveLength(1);
    await trackCreatedOrder(context, after);

    // A fresh session sees the dropped seat as available again.
    const fresh = await inventory(context.request, state.showtimeId);
    expect(fresh.seats.find((s) => s.seatCode === dropped.seatCode)?.availability).toBe(
      'available',
    );
  });

  test('confirming the order returns the fake PayOS checkout link', async ({ page, context }) => {
    await openSeatMap(page, state);
    await pickWorkingSeats(page, context, 1);
    await continueToWizard(page);
    await fillContact(page, 'E2E Guest', 'e2e-guest@example.com');
    const receipt = await submitCreateOrder(page);

    // Never follow the (fake) PayOS navigation; just observe it.
    const payosRequest = page.waitForRequest('https://pay.payos.vn/**');
    await context.route('https://pay.payos.vn/**', (route) => route.abort());
    await page.getByRole('button', { name: 'Confirm & pay with PayOS' }).click();
    const req = await payosRequest;
    expect(req.url()).toContain('fake_');

    const order = await checkoutApi(context, receipt.orderId);
    expect(order.status).toBe('pending_payment');
    expect(order.paymentExpiresAt).not.toBeNull();
    await trackCreatedOrder(context, order);
    await context.unroute('https://pay.payos.vn/**');
  });

  test('second guest hitting a taken seat keeps their data and can reseat', async ({
    page,
    context,
    browser,
  }) => {
    // Guest A selects two seats first (selection alone does not hold anything).
    // Prefer run heads so guest B can grab the contested seat alone; fall back
    // to any working pair on rooms too fragmented for that.
    await openSeatMap(page, state);
    const pair = await conflictSeats(context.request, state.showtimeId);
    let seats: InventorySeat[];
    if (pair) {
      for (const seat of pair) {
        if (!(await pressSeat(page, seat.seatCode)))
          throw new Error(`Could not press ${seat.seatCode}`);
      }
      seats = pair;
    } else {
      seats = await pickWorkingSeats(page, context, 2);
    }
    const contested = seats[0]!;
    await continueToWizard(page);
    await fillContact(page, 'E2E Guest A', 'e2e-guest-a@example.com');

    // Guest B orders the contested seat before A submits.
    const ctxB = await browser.newContext({ baseURL: env.baseUrl });
    const pageB = await ctxB.newPage();
    try {
      await openSeatMap(pageB, state);
      const pressedContested = await pressSeat(pageB, contested.seatCode);
      if (!pressedContested) throw new Error(`Could not select ${contested.seatCode} for guest B`);
      // A single seat can still trigger the orphan rule; add a working seat if it does.
      const bContinue = pageB.getByRole('button', { name: 'Continue', exact: true });
      const bOk = await expect
        .poll(() => bContinue.isEnabled(), { timeout: 3_000 })
        .toBe(true)
        .then(
          () => true,
          () => false,
        );
      if (!bOk) await pickWorkingSeats(pageB, ctxB, 1);
      await continueToWizard(pageB);
      await fillContact(pageB, 'E2E Guest B', 'e2e-guest-b@example.com');
      const receiptB = await submitCreateOrder(pageB);
      await trackCreatedOrder(ctxB, receiptB);
    } finally {
      await pageB.close();
    }

    await page.getByRole('button', { name: 'Create order' }).click();

    // The conflicting seat is removed from the order; contact input is kept.
    await expect(page.getByText(/no longer available and (was|were) removed/)).toBeVisible();
    await expect(page.getByLabel('Email')).toHaveValue('e2e-guest-a@example.com');

    const inv = await inventory(context.request, state.showtimeId);
    const taken = inv.seats.find((s) => s.seatCode === contested.seatCode);
    expect(taken?.availability).toBe('held');

    // Reseat on the seat map: the kept seat is still selected, pick one more.
    await page.getByRole('link', { name: 'Change seats' }).first().click();
    await expect(page).toHaveURL(/\/seats(\?|$)/);
    await expect(seatButton(page, seats[1]!.seatCode)).toHaveAttribute('aria-pressed', 'true');
    await pickWorkingSeats(page, context, 1);
    await continueToWizard(page);
    const receiptA = await submitCreateOrder(page);
    await trackCreatedOrder(context, receiptA);
    await ctxB.close();
  });
});
