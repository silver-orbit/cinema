import { describe, expect, it } from 'vitest';
import { serializePaymentEvent, signPaymentEvent, type CallbackKeys } from '../src';
import { event, signature, timestamp } from './booking.fixture';

const FIXTURE_KEYS: CallbackKeys = {
  apiKey: 'fixture-only-callback-key',
  secret: 'fixture-only',
};

describe('payment-callback contract helpers', () => {
  it('serializes canonical bytes matching the shared fixture signature', () => {
    const rawBody = serializePaymentEvent(event);
    expect(rawBody.toString('utf8')).toBe(JSON.stringify(event));
    expect(signPaymentEvent(FIXTURE_KEYS.secret, timestamp, event.eventId, rawBody)).toBe(
      signature,
    );
  });
});
