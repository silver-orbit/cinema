import {
  paymentEventAckSchema,
  serializePaymentEvent,
  signPaymentEvent,
  type CallbackKeys,
  type PaymentEvent,
} from '@repo/backend';
import { errorResponseSchema, successResponseSchema } from '@repo/contracts';
import type { Logger } from 'pino';
import {
  isRetryableCallbackStatus,
  parseRetryAfterSeconds,
  type RelaySendResult,
} from './relay.policy';

const ackEnvelopeSchema = successResponseSchema(paymentEventAckSchema);

export type CoreCallbackSenderConfig = {
  readonly url: string;
  readonly keys: CallbackKeys;
  readonly timeoutMs: number;
};

export interface PaymentCallbackSender {
  send(event: PaymentEvent): Promise<RelaySendResult>;
}

export class CoreCallbackSender implements PaymentCallbackSender {
  constructor(
    private readonly config: CoreCallbackSenderConfig,
    private readonly logger?: Logger,
    private readonly clock: () => Date = () => new Date(),
  ) {
    const parsed = new URL(config.url);
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
      throw new Error(
        'Callback URL must not contain credentials, query parameters, or URL fragments',
      );
    }
  }

  async send(event: PaymentEvent): Promise<RelaySendResult> {
    const { eventId, paymentId, orderId } = event;
    const body = serializePaymentEvent(event);
    const nowMs = this.clock().getTime();
    const timestamp = String(Math.floor(nowMs / 1000));
    const signature = signPaymentEvent(this.config.keys.secret, timestamp, eventId, body);

    try {
      const response = await fetch(this.config.url, {
        method: 'POST',
        redirect: 'manual',
        signal: AbortSignal.timeout(this.config.timeoutMs),
        headers: {
          'content-type': 'application/json',
          'x-request-id': eventId,
          'x-event-id': eventId,
          'x-api-key': this.config.keys.apiKey,
          'x-timestamp': timestamp,
          'x-signature': signature,
        },
        body: new Uint8Array(body),
      });

      if (response.status === 200) {
        return this.parseAck(response, eventId, paymentId, orderId);
      }

      const status = response.status;
      const retryable = isRetryableCallbackStatus(status);
      const retryAfterSeconds = parseRetryAfterSeconds(
        response.headers.get('retry-after'),
        this.clock().getTime(),
      );
      const error = await this.classifyHttpError(response, status);

      this.logger?.warn(
        { eventId, paymentId, orderId, httpStatus: status, error, retryable },
        'Payment callback rejected by Core',
      );

      return { kind: 'error', error, retryable, retryAfterSeconds };
    } catch (err) {
      const error = isTimeoutError(err) ? 'callback_timeout' : 'callback_unconfirmed';
      this.logger?.warn(
        { eventId, paymentId, orderId, error },
        'Payment callback delivery failed before ACK',
      );
      return { kind: 'error', error, retryable: true };
    }
  }

  private async parseAck(
    response: Response,
    eventId: string,
    paymentId: string,
    orderId: string,
  ): Promise<RelaySendResult> {
    let rawJson: unknown;
    try {
      rawJson = await response.json();
    } catch {
      this.logger?.warn(
        { eventId, paymentId, orderId },
        'Payment callback returned non-JSON 200 response',
      );
      return { kind: 'error', error: 'invalid_ack', retryable: true };
    }

    const parsed = ackEnvelopeSchema.safeParse(rawJson);
    if (!parsed.success) {
      this.logger?.warn(
        { eventId, paymentId, orderId },
        'Payment callback returned invalid ACK schema',
      );
      return { kind: 'error', error: 'invalid_ack', retryable: true };
    }

    if (parsed.data.data.eventId !== eventId) {
      this.logger?.warn(
        { eventId, ackEventId: parsed.data.data.eventId, paymentId, orderId },
        'Payment callback ACK eventId did not match sent event',
      );
      return { kind: 'error', error: 'ack_event_id_mismatch', retryable: true };
    }

    return { kind: 'ack', ack: parsed.data.data };
  }

  private async classifyHttpError(response: Response, status: number): Promise<string> {
    if (status === 409) {
      try {
        const parsed = errorResponseSchema.safeParse(await response.json());
        if (parsed.success && parsed.data.code === 'PAYMENT.EVENT_CONFLICT') {
          return 'callback_event_conflict';
        }
      } catch {
        // Fall through to generic status code error.
      }
      return 'callback_http_409';
    }

    await response.body?.cancel();
    return `callback_http_${status}`;
  }
}

function isTimeoutError(err: unknown): boolean {
  return err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
}
