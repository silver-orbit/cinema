import { createHmac } from 'node:crypto';
import type { PaymentEvent } from './payment-events';

export type CallbackKeys = { apiKey: string; secret: string };

export function serializePaymentEvent(event: PaymentEvent): Buffer {
  const { eventId, paymentId, orderId, status, amount, currency, occurredAt } = event;
  return Buffer.from(
    JSON.stringify({ eventId, paymentId, orderId, status, amount, currency, occurredAt }),
    'utf8',
  );
}

export function signPaymentEvent(
  secret: string,
  timestamp: string,
  eventId: string,
  body: Buffer,
): string {
  return createHmac('sha256', secret)
    .update(`${timestamp}.${eventId}.`, 'utf8')
    .update(body)
    .digest('hex');
}
