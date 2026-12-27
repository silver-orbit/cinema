import { expect, type Page } from '@playwright/test';
import { confirmViaUi } from './checkout';
import { payMockCheckout } from './payment';

const TICKET_TIMEOUT = 30_000;

interface Checkout {
  orderId: string;
  bookingCode: string;
}

/** Selects seats on an open seat map and continues to the contact form. */
export async function chooseSeats(page: Page, codes: string[]) {
  for (const code of codes) {
    const seat = page.getByRole('button', { name: new RegExp(`^Seat ${code},`) });
    await seat.click();
    await expect(seat).toHaveAttribute('aria-pressed', 'true');
  }
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByLabel('Full name')).toBeVisible();
}

export async function submitOrder(page: Page): Promise<Checkout> {
  const created = page.waitForResponse(
    (r) => new URL(r.url()).pathname === '/api/v1/orders' && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Create order' }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  const { data } = (await response.json()) as { data: Checkout };
  await expect(page).toHaveURL(`/checkout/${data.orderId}`);
  return data;
}

/** Pays the open bill and reads the ticket codes shown to the customer. */
export async function payAndReadTickets(page: Page, orderId: string): Promise<string[]> {
  const { checkoutUrl } = await confirmViaUi(page, orderId);
  await payMockCheckout(checkoutUrl);
  await page.goto(`/checkout/${orderId}`);
  await expect(page.getByRole('heading', { name: 'Payment confirmed' })).toBeVisible({
    timeout: TICKET_TIMEOUT,
  });
  await page.getByRole('link', { name: 'View tickets' }).click();
  const tickets = page.getByRole('region', { name: 'Your tickets' });
  await expect(tickets.getByRole('img', { name: /^Ticket QR for seat/ }).first()).toBeVisible();
  return tickets.locator('code').allInnerTexts();
}
