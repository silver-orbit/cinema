import { describe, expect, it } from 'vitest';
import {
  PAYMENT_EVENT_SKEW_SECONDS,
  serializePaymentEvent,
  signPaymentEvent,
  verifyPaymentEventCallback,
  type CallbackKeys,
} from '../src';
import { event, signature, timestamp } from './booking.fixture';

const FIXTURE_KEYS: CallbackKeys = {
  apiKey: 'fixture-only-callback-key',
  secret: 'fixture-only',
};

describe('payment-callback contract helpers', () => {
  it('serializes canonical bytes matching the shared fixture signature and verifies valid callbacks', () => {
    const rawBody = serializePaymentEvent(event);
    expect(rawBody.toString('utf8')).toBe(JSON.stringify(event));
    expect(signPaymentEvent(FIXTURE_KEYS.secret, timestamp, event.eventId, rawBody)).toBe(
      signature,
    );

    const verified = verifyPaymentEventCallback({
      headers: {
        'X-Api-Key': FIXTURE_KEYS.apiKey,
        'X-Event-Id': event.eventId,
        'X-Timestamp': timestamp,
        'X-Signature': signature,
        'X-Request-Id': 'req-callback-01',
      },
      rawBody,
      keys: FIXTURE_KEYS,
      nowSeconds: Number(timestamp) + 120,
    });

    expect(verified).toEqual({
      ok: true,
      event,
      timestamp: Number(timestamp),
      requestId: 'req-callback-01',
    });
  });

  it('accepts timestamps within 5 minutes (300s) and rejects skew beyond 5 minutes with 401', () => {
    const rawBody = serializePaymentEvent(event);
    const sentAt = Number(timestamp);
    const baseHeaders = {
      'x-api-key': FIXTURE_KEYS.apiKey,
      'x-event-id': event.eventId,
      'x-timestamp': timestamp,
      'x-signature': signature,
    };

    expect(
      verifyPaymentEventCallback({
        headers: baseHeaders,
        rawBody,
        keys: FIXTURE_KEYS,
        nowSeconds: sentAt + PAYMENT_EVENT_SKEW_SECONDS,
      }).ok,
    ).toBe(true);

    expect(
      verifyPaymentEventCallback({
        headers: baseHeaders,
        rawBody,
        keys: FIXTURE_KEYS,
        nowSeconds: sentAt - PAYMENT_EVENT_SKEW_SECONDS,
      }).ok,
    ).toBe(true);

    expect(
      verifyPaymentEventCallback({
        headers: baseHeaders,
        rawBody,
        keys: FIXTURE_KEYS,
        nowSeconds: sentAt + PAYMENT_EVENT_SKEW_SECONDS + 1,
      }),
    ).toEqual({
      ok: false,
      status: 401,
      reason: 'timestamp_skew',
    });

    expect(
      verifyPaymentEventCallback({
        headers: baseHeaders,
        rawBody,
        keys: FIXTURE_KEYS,
        nowSeconds: sentAt - PAYMENT_EVENT_SKEW_SECONDS - 1,
      }),
    ).toEqual({
      ok: false,
      status: 401,
      reason: 'timestamp_skew',
    });
  });

  it('rejects wrong signature, tampered body, wrong API key, and mismatched eventId', () => {
    const rawBody = serializePaymentEvent(event);
    const sentAt = Number(timestamp);
    const validHeaders = {
      'x-api-key': FIXTURE_KEYS.apiKey,
      'x-event-id': event.eventId,
      'x-timestamp': timestamp,
      'x-signature': signature,
    };

    expect(
      verifyPaymentEventCallback({
        headers: { ...validHeaders, 'x-signature': '0'.repeat(64) },
        rawBody,
        keys: FIXTURE_KEYS,
        nowSeconds: sentAt,
      }),
    ).toEqual({
      ok: false,
      status: 401,
      reason: 'invalid_signature',
    });

    const tamperedBody = serializePaymentEvent({ ...event, status: 'succeeded', amount: 100_000 });
    expect(
      verifyPaymentEventCallback({
        headers: validHeaders,
        rawBody: tamperedBody,
        keys: FIXTURE_KEYS,
        nowSeconds: sentAt,
      }),
    ).toEqual({
      ok: false,
      status: 401,
      reason: 'invalid_signature',
    });

    expect(
      verifyPaymentEventCallback({
        headers: { ...validHeaders, 'x-api-key': 'wrong-api-key' },
        rawBody,
        keys: FIXTURE_KEYS,
        nowSeconds: sentAt,
      }),
    ).toEqual({
      ok: false,
      status: 401,
      reason: 'invalid_api_key',
    });

    const mismatchedHeaderEventId = '11111111-2222-4333-8444-555555555555';
    const mismatchedSig = signPaymentEvent(
      FIXTURE_KEYS.secret,
      timestamp,
      mismatchedHeaderEventId,
      rawBody,
    );
    expect(
      verifyPaymentEventCallback({
        headers: {
          ...validHeaders,
          'x-event-id': mismatchedHeaderEventId,
          'x-signature': mismatchedSig,
        },
        rawBody,
        keys: FIXTURE_KEYS,
        nowSeconds: sentAt,
      }),
    ).toEqual({
      ok: false,
      status: 400,
      reason: 'event_id_mismatch',
    });
  });
});
