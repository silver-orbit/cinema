import { generateKeyPairSync } from 'node:crypto';
import nodemailer from 'nodemailer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadEnv } from '@/config';
import { createMailer, SMTP_TIMEOUT_MS } from '@/mail';
import { SEND_LEASE_MS } from '@/services/emails.policy';

const publicKey = generateKeyPairSync('ed25519')
  .publicKey.export({ type: 'spki', format: 'der' })
  .toString('base64');

function makeEnv(overrides: Record<string, string> = {}) {
  return loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://notification:notification@localhost:5432/cinema_test',
    API_SERVICE_PUBLIC_KEY: publicKey,
    SMTP_HOST: 'smtp.cinema.local',
    SMTP_PORT: '1025',
    MAIL_FROM: 'Cinema <no-reply@cinema.local>',
    ...overrides,
  });
}

describe('createMailer', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sets connection, greeting, and socket timeouts well below the 60s outbox send lease', async () => {
    const sendMail = vi.fn(async () => ({ messageId: '<msg-1@cinema.local>' }));
    const createTransportSpy = vi
      .spyOn(nodemailer, 'createTransport')
      .mockReturnValue({ sendMail } as unknown as ReturnType<typeof nodemailer.createTransport>);

    const mailer = createMailer(makeEnv());
    const result = await mailer.send({
      to: 'user@cinema.local',
      subject: 'Hello',
      text: 'Plain body',
      html: '<p>HTML body</p>',
    });

    expect(SMTP_TIMEOUT_MS).toBe(10_000);
    expect(SMTP_TIMEOUT_MS * 3).toBeLessThan(SEND_LEASE_MS);
    expect(createTransportSpy).toHaveBeenCalledWith({
      host: 'smtp.cinema.local',
      port: 1025,
      secure: false,
      auth: undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 10_000,
    });
    expect(sendMail).toHaveBeenCalledWith({
      from: 'Cinema <no-reply@cinema.local>',
      to: 'user@cinema.local',
      subject: 'Hello',
      text: 'Plain body',
      html: '<p>HTML body</p>',
    });
    expect(result).toEqual({ messageId: '<msg-1@cinema.local>' });
  });
});
