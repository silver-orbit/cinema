import type { Server } from 'node:http';
import { expect, test } from '@playwright/test';
import { startFakeOpenAi } from './support/fake-openai';
import { readRunState, type RunState } from './support/run-state';

const email = process.env.E2E_CUSTOMER_EMAIL ?? 'demo-customer@cinema.local';
const password = process.env.E2E_CUSTOMER_PASSWORD;

let model: Server;
let state: RunState;

test.beforeAll(async () => {
  test.skip(!password, 'E2E_CUSTOMER_PASSWORD is required');
  state = readRunState();
  model = await startFakeOpenAi(state.movieTitle, state.showDate);
});

test.afterAll(() => {
  model?.close();
});

test('a guest signs in from the chat, asks and lands on the seats', async ({ page }) => {
  await page.goto('/cinemas');
  await page.getByRole('button', { name: 'Open assistant' }).click();
  await page.getByRole('link', { name: 'Sign in to chat' }).click();
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fcinemas/);

  await page.getByLabel('Email').fill(email);
  await page.locator('input[type="password"]').fill(password!);
  await page.locator('input[type="password"]').press('Enter');
  await expect(page).toHaveURL(/\/cinemas$/);

  const chat = page.getByRole('region', { name: 'CVA assistant' });
  await chat.getByLabel('Your question').fill('When is it on?');
  await chat.getByRole('button', { name: 'Send' }).click();

  await expect(chat.getByText('Here are the screenings.')).toBeVisible();
  await expect(chat.getByRole('button', { name: 'What is it about?' })).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Open assistant' }).click();
  await expect(chat.getByText('Here are the screenings.')).toBeVisible();
  await chat.locator(`a[href="/showtimes/${state.showtimeId}/seats"]`).click();
  await expect(page).toHaveURL(`/showtimes/${state.showtimeId}/seats`);
  await expect(chat).toBeHidden();
});
