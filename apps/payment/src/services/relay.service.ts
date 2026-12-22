import {
  paymentEventAckSchema,
  signPaymentEvent,
  type CallbackKeys,
  type PaymentEvent,
} from '@repo/backend';
import { successResponseSchema } from '@repo/contracts';
import type { RelayRepository, RelayResult } from '../model/relay.repository';

const ackSchema = successResponseSchema(paymentEventAckSchema);

export class RelayService {
  constructor(
    private readonly repository: RelayRepository,
    private readonly url: string,
    private readonly keys: CallbackKeys,
  ) {}
  async runBatch() {
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let i = 0; i < 5; i++) {
          const claim = await this.repository.claim();
          if (!claim) return;
          await this.repository.complete(claim, await this.send(claim.event));
        }
      }),
    );
  }

  private async send(event: PaymentEvent): Promise<RelayResult> {
    const { eventId, paymentId, orderId, status, amount, currency, occurredAt } = event;
    const body = Buffer.from(
      JSON.stringify({ eventId, paymentId, orderId, status, amount, currency, occurredAt }),
    );
    const time = String(Math.floor(Date.now() / 1000));
    try {
      const response = await fetch(this.url, {
        method: 'POST',
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
        headers: {
          'content-type': 'application/json',
          'x-request-id': eventId,
          'x-event-id': eventId,
          'x-api-key': this.keys.apiKey,
          'x-timestamp': time,
          'x-signature': signPaymentEvent(this.keys.secret, time, eventId, body),
        },
        body,
      });
      if (response.status === 200) {
        const parsed = ackSchema.safeParse(await response.json());
        if (parsed.success && parsed.data.data.eventId === eventId)
          return { ack: parsed.data.data };
        return { error: 'invalid_ack', retry: true };
      }
      await response.body?.cancel();
      const code = response.status;
      const retry = code === 408 || code === 429 || code >= 500;
      return {
        error: 'callback_http_' + code,
        retry,
        retryAfter: retryAfter(response.headers.get('retry-after')),
      };
    } catch {
      return { error: 'callback_unconfirmed', retry: true };
    }
  }
}

function retryAfter(value: string | null) {
  if (!value) return;
  const seconds = /^\d+$/.test(value)
    ? Number(value)
    : Math.ceil((Date.parse(value) - Date.now()) / 1000);
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds, 2147483647);
}
