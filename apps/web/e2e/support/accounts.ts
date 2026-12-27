import { expect, type Page } from '@playwright/test';
import { adminApi, uniqueEmail } from './screenings';

export const E2E_PASSWORD = 'e2e correct horse battery';

export interface Account {
  email: string;
  password: string;
}

/** Demo staff work at another cinema, so each test hires its own. */
export async function createEmployee(
  role: 'staff' | 'manager',
  cinemaId: string,
): Promise<Account> {
  const email = uniqueEmail(role);
  await adminApi().post('/admin/users', {
    email,
    fullName: `E2E ${role}`,
    role,
    cinemaId,
    password: E2E_PASSWORD,
  });
  return { email, password: E2E_PASSWORD };
}

/** Signs in through the form and waits until the page asked for is open. */
export async function signIn(page: Page, { email, password }: Account, returnTo: string) {
  await page.goto(`/login?returnTo=${encodeURIComponent(returnTo)}`);
  await page.getByLabel('Email').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('input[type="password"]').press('Enter');
  await expect(page).toHaveURL(returnTo);
}
