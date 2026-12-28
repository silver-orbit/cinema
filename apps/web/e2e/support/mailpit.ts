import { expect, type Page } from '@playwright/test';

interface MessageList {
  messages: { ID: string; Subject: string }[];
}
interface Message {
  Subject: string;
  Text: string;
}

const MAIL_TIMEOUT = 30_000;

async function mailpit<T>(path: string): Promise<T> {
  const url = process.env.E2E_MAILPIT_URL ?? 'http://localhost:8025';
  const res = await fetch(`${url}/api/v1${path}`);
  if (!res.ok) throw new Error(`Mailpit answered HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** Waits for a mail to this address whose text matches. Use a new address in every test. */
export async function waitForMail(to: string, text: RegExp): Promise<Message> {
  let found: Message | undefined;
  await expect
    .poll(
      async () => {
        const query = encodeURIComponent(`to:"${to}"`);
        const { messages } = await mailpit<MessageList>(`/search?query=${query}`);
        for (const { ID } of messages) {
          const message = await mailpit<Message>(`/message/${ID}`);
          if (text.test(message.Text)) {
            found = message;
            return true;
          }
        }
        return false;
      },
      { message: `mail to ${to}`, timeout: MAIL_TIMEOUT },
    )
    .toBe(true);
  return found!;
}

/** Reads the six-digit code from the newest mail that has one. */
export async function readOtp(to: string): Promise<string> {
  const code = /\b\d{6}\b/;
  const { Text } = await waitForMail(to, code);
  return code.exec(Text)![0];
}

export async function submitOtp(page: Page, code: string) {
  const boxes = page.getByRole('group', { name: 'Verification code' }).getByRole('textbox');
  await boxes.first().click();
  await page.keyboard.type(code);
  await expect(boxes.last()).toHaveValue(code.at(-1)!);
  await page.keyboard.press('Enter');
}
