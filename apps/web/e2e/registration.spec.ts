import { expect, test } from '@playwright/test';
import { E2E_PASSWORD, signIn } from './support/accounts';
import { readOtp, submitOtp } from './support/mailpit';
import { resetRateLimits } from './support/redis';
import { uniqueEmail } from './support/screenings';

test('a visitor registers with a mailed code, then signs in and opens the booking history', async ({
  page,
  browser,
}) => {
  await resetRateLimits();
  const email = uniqueEmail('member');

  await page.goto('/register');
  await page.getByLabel('Full name').fill('E2E Member');
  await page.getByLabel('Email').fill(email);
  const passwords = page.locator('input[type="password"]');
  await passwords.nth(0).fill(E2E_PASSWORD);
  await passwords.nth(1).fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
  await submitOtp(page, await readOtp(email));
  await expect(page).toHaveURL('/');

  const context = await browser.newContext();
  const returning = await context.newPage();
  await signIn(returning, { email, password: E2E_PASSWORD }, '/account/orders');
  await expect(returning.getByRole('heading', { name: 'Booking history' })).toBeVisible();
  await expect(returning.getByRole('heading', { name: 'No bookings yet' })).toBeVisible();
  await context.close();
});
