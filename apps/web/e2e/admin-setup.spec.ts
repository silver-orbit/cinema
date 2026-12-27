import { expect, test, type Page } from '@playwright/test';
import { signIn } from './support/accounts';
import { businessDate } from './support/catalog';
import { e2eEnv } from './support/env';
import { resetRateLimits } from './support/redis';
import { adminApi, uniqueTag } from './support/screenings';

const ROWS = 2;
const COLUMNS = 4;
const START_TIME = '14:00';

interface SeatType {
  code: string;
  name: string;
}

async function choose(page: Page, label: string, option: RegExp | string) {
  await page.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option }).click();
}

async function confirm(page: Page, label: string) {
  await page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

async function createCinema(page: Page, name: string) {
  await page.getByRole('button', { name: 'New cinema' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Cinema name').fill(name);
  await form.getByLabel('Street address').fill('1 E2E Street');
  await form.getByLabel('Ward / Commune').fill('E2E');
  await form.getByLabel('Province / City').fill('E2E');
  await page.getByRole('button', { name: 'Create draft cinema' }).click();
  await expect(form).toBeHidden();
  await page.getByLabel('Search').last().fill(name);
  await page.getByRole('button', { name: `Activate ${name}` }).click();
  await confirm(page, 'Activate');
  await expect(page.getByRole('button', { name: `Deactivate ${name}` })).toBeVisible();
  await page.getByRole('link', { name: `Manage rooms for ${name}` }).click();
}

async function createRoom(page: Page, code: string, name: string) {
  await page.getByRole('button', { name: 'Add room' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Code').fill(code);
  await form.getByLabel('Name').fill(name);
  const standard = form.getByRole('checkbox', { name: 'STANDARD' });
  if (!(await standard.isChecked())) await standard.click();
  await page.getByRole('button', { name: 'Create room' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  const roomsUrl = page.url();

  await page.getByRole('link', { name: `Edit seat layout for ${code}` }).click();
  await page.getByLabel('Rows').fill(String(ROWS));
  await page.getByLabel('Columns').fill(String(COLUMNS));
  await page.getByRole('button', { name: 'Apply size' }).click();
  const seatTypes = await adminApi().list<SeatType>('/admin/seat-types?limit=100');
  const { name: brush } = seatTypes.find((type) => type.code === 'STANDARD')!;
  await page.getByRole('group', { name: 'Brush' }).getByRole('button', { name: brush }).click();
  for (let row = 1; row <= ROWS; row++)
    for (let column = 1; column <= COLUMNS; column++)
      await page
        .getByRole('gridcell', { name: new RegExp(`^Row ${row}, column ${column},`) })
        .press('Enter');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await page.getByRole('button', { name: 'Publish' }).click();
  await confirm(page, 'Publish');
  await expect(page.getByText(/^Published v1/)).toBeVisible();

  await page.goto(roomsUrl);
  await page.getByRole('button', { name: `Actions for ${code}` }).click();
  await page.getByRole('menuitem', { name: 'Activate' }).click();
  await confirm(page, 'Activate');
}

async function createMovie(page: Page, title: string) {
  await page.goto('/admin/movies/new');
  await page.getByPlaceholder('Stellar Odyssey').fill(title);
  await page.getByLabel('Duration (minutes)').fill('90');
  await page.getByLabel('Release date').fill(businessDate(0));
  await page.getByLabel('Age rating').fill('P');
  await page.getByLabel('Poster URL').fill('https://placehold.co/300x450.png');
  await page.getByRole('checkbox', { name: 'Drama' }).click();
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/admin\/movies\/[0-9a-f-]{36}$/);
  const movieUrl = page.url();

  await page.getByRole('link', { name: 'Movie versions' }).click();
  await page.getByRole('button', { name: 'Add version' }).click();
  await page.getByLabel('Audio language').fill('vi');
  await page.getByRole('button', { name: 'Create version' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  await page.goto(movieUrl);
  await page.getByRole('button', { name: 'Publish movie' }).click();
  await confirm(page, 'Publish');
  await expect(page.getByRole('button', { name: 'Archive movie' })).toBeVisible();
}

async function createPriceList(page: Page, name: string, cinema: string, date: string) {
  await page.goto('/admin/pricing/new');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByRole('radio', { name: 'One cinema' }).check();
  await choose(page, 'Cinema', cinema);
  await page.getByLabel('Valid from').fill(date);
  const prices = page.getByRole('group', { name: 'Seat base prices' }).getByRole('textbox');
  await expect(prices.first()).toBeVisible();
  for (const price of await prices.all()) await price.fill('90000');
  await page.getByRole('button', { name: 'Create price list' }).click();
  await expect(page).toHaveURL(/\/admin\/pricing\/[0-9a-f-]{36}$/);
}

test('an admin sets up a cinema, a room, a movie and prices, then visitors see the screening', async ({
  page,
  browser,
}) => {
  await resetRateLimits();
  const { adminEmail, adminPassword } = e2eEnv();
  const tag = uniqueTag();
  const cinema = `E2E Setup Cinema ${tag}`;
  const room = `E2E Setup Room ${tag}`;
  const movie = `E2E Setup Movie ${tag}`;
  const showDate = businessDate(1);

  await signIn(page, { email: adminEmail, password: adminPassword }, '/admin/cinemas');
  await createCinema(page, cinema);
  await createRoom(page, `S${tag}`, room);
  await createMovie(page, movie);
  await createPriceList(page, `E2E Setup prices ${tag}`, cinema, showDate);

  await page.goto('/admin/showtimes');
  await page.getByRole('button', { name: 'New screening' }).click();
  const form = page.getByRole('dialog');
  await choose(page, 'Cinema', cinema);
  await choose(page, 'Room', new RegExp(room));
  await form.getByPlaceholder('Search published movies…').fill(movie);
  await form.getByRole('button', { name: movie }).click();
  await choose(page, 'Version', /2D/);
  await form.getByLabel('Date').fill(showDate);
  await form.getByLabel('Start time').fill(START_TIME);
  const scheduled = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/admin/showtimes'),
  );
  await form.getByRole('button', { name: 'Schedule screening' }).click();
  const { data } = (await (await scheduled).json()) as { data: { id: string } };
  await page.goto(`/admin/showtimes/${data.id}`);
  await page.getByRole('button', { name: 'Publish' }).click();
  await confirm(page, 'Publish');

  const context = await browser.newContext();
  const visitor = await context.newPage();
  await visitor.goto(`/showtimes?date=${showDate}`);
  await visitor.getByRole('link', { name: new RegExp(`Book ${START_TIME}, ${room}`) }).click();
  await expect(visitor.getByRole('button', { name: /^Seat [AB]0\d,/ })).toHaveCount(ROWS * COLUMNS);
  await context.close();
});
