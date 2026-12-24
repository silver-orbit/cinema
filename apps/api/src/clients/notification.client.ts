import {
  createServiceClient,
  createServiceTokenSigner,
  importServicePrivateKey,
  sendEmailDtoSchema,
  type SendEmailBody,
  type SendEmailDto,
  type ServiceClient,
} from '@repo/backend';
import type { Logger } from 'pino';
import { SERVICE_NAME, type NotificationConfig } from '@/config';

type SendEmailInput = SendEmailBody & { requestId?: string };

/** Call after commit. The caller decides how to handle an unconfirmed submission. */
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
    // `baseUrl` ends with `/api/v1`, so the path is `/internal/emails`.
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
        url: '/internal/emails',
        headers: { Authorization: `Bearer ${token}` },
        data: { template, to, data, idempotencyKey },
        requestId,
      });
    } catch (err) {
      // `data` holds the OTP code, so it stays out of the log.
      this.logger.error(
        { reason: err instanceof Error ? err.name : 'unknown', template, requestId },
        'failed to send email via notification service',
      );
      return undefined;
    }
  }
}
