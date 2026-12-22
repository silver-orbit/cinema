import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import {
  PAYMENT_EVENT_SKEW_SECONDS,
  paymentEventHeadersSchema,
  paymentEventSchema,
  paymentEventAckSchema,
  signPaymentEvent,
  UnauthorizedException,
  ValidationException,
  type CallbackKeys,
} from '@repo/backend';
import { SuccessResponse } from '@repo/contracts';
import { defineRoutes, route } from '@/common/http';
import { successResponseSchema } from '@/common/responses';
import type { PaymentEventsService } from '../services/payment-events.service';

const digest = (value: Buffer | string) => createHash('sha256').update(value).digest();

export function verifyCallback(keys: CallbackKeys | undefined): RequestHandler {
  return (req, res, next) => {
    const parsed = paymentEventHeadersSchema.safeParse(req.headers);
    if (!keys || !parsed.success || !Buffer.isBuffer(req.body)) throw new UnauthorizedException();
    const headers = parsed.data;
    const time = headers['x-timestamp'];
    const signature = signPaymentEvent(keys.secret, time, headers['x-event-id'], req.body);
    if (
      !timingSafeEqual(digest(keys.apiKey), digest(headers['x-api-key'])) ||
      !timingSafeEqual(Buffer.from(signature), Buffer.from(headers['x-signature'])) ||
      Math.abs(Math.floor(Date.now() / 1000) - Number(time)) > PAYMENT_EVENT_SKEW_SECONDS
    )
      throw new UnauthorizedException();
    res.locals.paymentFingerprint = digest(req.body).toString('hex');
    try {
      req.body = JSON.parse(req.body.toString('utf8')) as unknown;
    } catch {
      throw new ValidationException({ details: [{ message: 'Invalid payment event' }] });
    }
    next();
  };
}

export function paymentEventsRoutes(service: PaymentEventsService) {
  return defineRoutes('/internal', 'Payment events', [
    route({
      method: 'post',
      path: '/payment-events',
      access: 'public',
      paymentCallback: true,
      operationId: 'receivePaymentEvent',
      summary: 'Apply a verified payment event once',
      description:
        'Requires an API key and HMAC-SHA256 over timestamp.eventId. followed by the raw JSON bytes. Acknowledge only after commit.',
      request: {
        body: paymentEventSchema,
        headers: paymentEventHeadersSchema.omit({ 'x-api-key': true }),
      },
      response: successResponseSchema(paymentEventAckSchema, 'PaymentEventAckResponse'),
      errors: [401, 409],
      handler: async ({ body, headers, res }) => {
        const fingerprint: unknown = res.locals.paymentFingerprint;
        if (typeof fingerprint !== 'string') throw new UnauthorizedException();
        if (headers['x-event-id'] !== body.eventId)
          throw new ValidationException({ details: [{ message: 'Invalid payment event' }] });
        return SuccessResponse.of(await service.receive(body, fingerprint));
      },
    }),
  ]);
}
