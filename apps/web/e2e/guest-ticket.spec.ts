import { expect, test } from '@playwright/test';
import { chooseSeats, payAndReadTickets, submitOrder } from './support/booking';
import { submitOtp, readOtp, waitForMail } from './support/mailpit';
import { requireServiceKey } from './support/payment';
import { resetRateLimits } from './support/redis';
import { createScreening, uniqueEmail } from './support/screenings';

const TWO_DAYS = 2 * 24 * 60;

test.beforeEach(async () => {
  requireServiceKey(test.info());
  await resetRateLimits();
});

test('a guest pays, gets the tickets by email and finds them again with a code', async ({
  page,
  browser,
}) => {
  const { showtimeId } = await createScreening(TWO_DAYS);
  const email = uniqueEmail('guest');

  await page.goto(`/showtimes/${showtimeId}/seats`);
  await chooseSeats(page, ['A01', 'A02']);
  await page.getByLabel('Full name').fill('E2E Guest');
  await page.getByLabel('Email').fill(email);
  const order = await submitOrder(page);
  const codes = await payAndReadTickets(page, order.orderId);
  expect(codes).toHaveLength(2);

  const mail = await waitForMail(email, new RegExp(order.bookingCode));
  const text = mail.Text.replace(/\s/g, '');
  for (const code of codes) expect(text).toContain(code);

  // A new browser has no guest session, only the email.
  const context = await browser.newContext();
  const lookup = await context.newPage();
  await lookup.goto('/tickets');
  await lookup.getByLabel('Email').fill(email);
  await lookup.getByRole('button', { name: 'Send verification code' }).click();
  await expect(lookup.getByRole('heading', { name: 'Enter verification code' })).toBeVisible();
  await submitOtp(lookup, await readOtp(email));
  await lookup.getByRole('link', { name: new RegExp(order.bookingCode) }).click();
  await expect(lookup.getByRole('img', { name: 'Entry QR code for seat A1' })).toBeVisible();
  await context.close();
});
