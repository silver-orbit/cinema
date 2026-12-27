import { expect, test, type Page } from '@playwright/test';
import { createEmployee, signIn } from './support/accounts';
import { chooseSeats, payAndReadTickets, submitOrder } from './support/booking';
import { requireServiceKey } from './support/payment';
import { resetRateLimits } from './support/redis';
import { CHECK_IN_START_MINUTES, createDraftScreening, uniqueEmail } from './support/screenings';

test.beforeEach(async () => {
  requireServiceKey(test.info());
  await resetRateLimits();
});

async function verifyCode(page: Page, code: string) {
  await page.getByLabel('Ticket code').fill(code);
  await page.getByRole('button', { name: 'Verify', exact: true }).click();
}

test('a manager opens sales, then staff check a ticket in once', async ({ page, browser }) => {
  const { showtimeId, cinema } = await createDraftScreening(CHECK_IN_START_MINUTES);
  const manager = await createEmployee('manager', cinema.id);
  const staff = await createEmployee('staff', cinema.id);

  await signIn(page, manager, `/admin/showtimes/${showtimeId}`);
  await page.getByRole('button', { name: 'Publish' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByRole('button', { name: 'Cancel screening' })).toBeVisible();

  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await guest.goto(`/showtimes/${showtimeId}/seats`);
  await chooseSeats(guest, ['A01', 'A02']);
  await guest.getByLabel('Full name').fill('E2E Guest');
  await guest.getByLabel('Email').fill(uniqueEmail('check-in'));
  const order = await submitOrder(guest);
  const [code] = await payAndReadTickets(guest, order.orderId);
  await guestContext.close();

  const staffContext = await browser.newContext();
  const desk = await staffContext.newPage();
  await signIn(desk, staff, '/staff/check-in');
  await desk.getByRole('tab', { name: 'Manual entry' }).click();
  await verifyCode(desk, code!);
  await expect(desk.getByRole('heading', { name: 'Valid ticket' })).toBeVisible();
  await desk.getByRole('button', { name: 'Check in' }).click();
  await expect(desk.getByRole('heading', { name: 'Checked in' })).toBeVisible();

  await desk.getByRole('button', { name: 'Scan next ticket' }).click();
  await verifyCode(desk, code!);
  await expect(desk.getByRole('heading', { name: 'Already checked in' })).toBeVisible();

  await desk.goto(`/staff/showtimes/${showtimeId}/attendance`);
  const attendance = desk.getByRole('table', { name: 'Attendance' });
  await expect(attendance.getByRole('row', { name: /A1.*Checked in/ })).toBeVisible();
  await expect(attendance.getByRole('row', { name: /A2.*Not checked in/ })).toBeVisible();
  await staffContext.close();
});
