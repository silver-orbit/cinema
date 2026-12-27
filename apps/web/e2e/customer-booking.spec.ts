import { expect, test } from '@playwright/test';
import { signIn } from './support/accounts';
import { chooseSeats, payAndReadTickets, submitOrder } from './support/booking';
import { requireServiceKey } from './support/payment';
import { resetRateLimits } from './support/redis';
import { createScreening } from './support/screenings';

const ONE_DAY = 24 * 60;
const customer = {
  email: process.env.E2E_CUSTOMER_EMAIL ?? 'demo-customer@cinema.local',
  password: process.env.E2E_CUSTOMER_PASSWORD ?? '',
};

test.beforeEach(async () => {
  test.skip(!customer.password, 'E2E_CUSTOMER_PASSWORD is required');
  requireServiceKey(test.info());
  await resetRateLimits();
});

test('a customer goes from the movie page to a paid ticket in the booking history', async ({
  page,
}) => {
  const { showtimeId, showDate, movie, cinema } = await createScreening(ONE_DAY);
  await signIn(page, customer, `/movies/${movie.slug}`);

  const [, month, day] = showDate.split('-');
  await page.getByRole('button', { name: `${day}/${month}` }).click();
  await page.getByRole('button', { name: cinema.name }).click();
  await page.locator(`a[href="/showtimes/${showtimeId}/seats"]`).click();
  await chooseSeats(page, ['A01']);
  await expect(page.getByLabel('Full name')).toHaveValue(/\S/);
  await expect(page.getByLabel('Email')).toHaveValue(customer.email);
  const order = await submitOrder(page);
  expect(await payAndReadTickets(page, order.orderId)).toHaveLength(1);

  await page.goto('/account/orders');
  await page.getByRole('link', { name: new RegExp(order.bookingCode) }).click();
  await expect(page.getByRole('img', { name: 'Entry QR code for seat A1' })).toBeVisible();
});
