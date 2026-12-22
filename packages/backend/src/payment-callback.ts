import { createHmac } from 'node:crypto';

export type CallbackKeys = { apiKey: string; secret: string };

export function signPaymentEvent(secret: string, timestamp: string, eventId: string, body: Buffer) {
  return createHmac('sha256', secret).update(`${timestamp}.${eventId}.`).update(body).digest('hex');
}
