import {
  createServiceClient,
  createServiceTokenSigner,
  importServicePrivateKey,
  type ServiceClient,
} from '@repo/backend';
import type { Logger } from 'pino';
import { z } from 'zod';
import { SERVICE_NAME, type NotificationConfig } from '@/config';

export const EMAIL_TEMPLATES = ['email-verification', 'password-reset', 'email-change'] as const;
export type EmailTemplate = (typeof EMAIL_TEMPLATES)[number];

export type OtpEmailData = {
  fullName: string;
  code: string;
  expiresInMinutes: number;
};

export type EmailTemplateDataMap = {
  'email-verification': OtpEmailData;
  'password-reset': OtpEmailData;
  'email-change': OtpEmailData;
};

/** One variant per template, so `data` is checked against the chosen `template`. */
export type SendEmailInput = {
  [T in EmailTemplate]: {
    template: T;
    to: string;
    data: EmailTemplateDataMap[T];
    /** Same key on a retry returns the same message and never sends twice. */
    idempotencyKey: string;
    /** `req.id` of the user request, forwarded as `x-request-id`. */
    requestId?: string;
  };
}[EmailTemplate];

export type SendEmailResult = {
  id: string;
};

/** What callers depend on, so tests can pass a fake. */
export type Mailer = {
  send(input: SendEmailInput): Promise<SendEmailResult | undefined>;
};

const sendEmailResultSchema = z.object({ id: z.uuid() });

/**
 * Sends email through the notification service. Call after the transaction commits.
 * Never throws: a failure is logged and the user request keeps its result.
 */
export class MailerService implements Mailer {
  private readonly signToken: ReturnType<typeof createServiceTokenSigner>;
  private readonly call: ServiceClient;

  constructor(
    config: NotificationConfig,
    private readonly logger: Logger,
    client?: ServiceClient,
  ) {
    this.signToken = createServiceTokenSigner(
      SERVICE_NAME,
      importServicePrivateKey(config.servicePrivateKey),
    );
    // baseUrl ends with /api/v1, so the path is `/emails`.
    this.call =
      client ?? createServiceClient({ baseUrl: config.baseUrl, timeoutMs: config.timeoutMs });
  }

  async send({
    template,
    to,
    data,
    idempotencyKey,
    requestId,
  }: SendEmailInput): Promise<SendEmailResult | undefined> {
    try {
      // A fresh token per request: tokens live 60 seconds.
      const token = await this.signToken('notification', 'emails:send');
      return await this.call(sendEmailResultSchema, {
        method: 'POST',
        url: '/emails',
        headers: { Authorization: `Bearer ${token}` },
        data: { template, to, data, idempotencyKey },
        requestId,
      });
    } catch (err) {
      // `data` holds the OTP code, so it stays out of the log.
      this.logger.error(
        { err, template, idempotencyKey, requestId },
        'failed to send email via notification service',
      );
      return undefined;
    }
  }
}
