import {
  createServiceClient,
  createServiceTokenSigner,
  importServicePrivateKey,
  sendEmailDtoSchema,
  type EmailTemplate,
  type EmailTemplateDataMap,
  type SendEmailDto,
  type ServiceClient,
} from '@repo/backend';
import type { Logger } from 'pino';
import { SERVICE_NAME, type NotificationConfig } from '@/config';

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

/**
 * Client for the internal `notification` service. Call after the transaction commits.
 * Never throws: a failure is logged and the user request keeps its result.
 */
export class NotificationClient {
  private readonly signToken: ReturnType<typeof createServiceTokenSigner>;
  private readonly call: ServiceClient;

  constructor(
    config: NotificationConfig,
    private readonly logger: Logger,
  ) {
    this.signToken = createServiceTokenSigner(
      SERVICE_NAME,
      importServicePrivateKey(config.servicePrivateKey),
    );
    // `baseUrl` ends with `/api/v1`, so the path is `/emails`.
    this.call = createServiceClient({ baseUrl: config.baseUrl, timeoutMs: config.timeoutMs });
  }

  async send({
    template,
    to,
    data,
    idempotencyKey,
    requestId,
  }: SendEmailInput): Promise<SendEmailDto | undefined> {
    try {
      // A fresh token per request: service tokens live 60 seconds.
      const token = await this.signToken('notification', 'emails:send');
      return await this.call(sendEmailDtoSchema, {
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
