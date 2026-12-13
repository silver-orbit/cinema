import nodemailer from 'nodemailer';
import type { Env } from '@/config';

export type MailMessage = { to: string; subject: string; text: string; html?: string };

/** Bound each SMTP phase well below the 60s outbox send lease so slow relays never cause duplicate claims. */
export const SMTP_TIMEOUT_MS = 10_000;

/** SMTP mailer: Mailpit locally, Resend SMTP on the cloud. */
export function createMailer(env: Env) {
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
    connectionTimeout: SMTP_TIMEOUT_MS,
    greetingTimeout: SMTP_TIMEOUT_MS,
    socketTimeout: SMTP_TIMEOUT_MS,
  });

  return {
    async send(message: MailMessage) {
      const info = await transport.sendMail({ from: env.MAIL_FROM, ...message });
      return { messageId: info.messageId };
    },
  };
}

export type Mailer = ReturnType<typeof createMailer>;
