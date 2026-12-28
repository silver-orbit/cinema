import { describe, expect, it } from 'vitest';
import { PayosAdapter } from '@/providers/payos';
import { WebhookVerificationError } from '@/services/payments.ports';
import {
  buildSanitizedPayosProbeWebhook,
  buildSanitizedPayosWebhook,
  TEST_PAYOS_CHECKSUM_KEY,
} from './fixtures/payos-webhook.fixtures';

function createAdapter() {
  return new PayosAdapter({
    clientId: 'test-client-id',
    apiKey: 'test-api-key',
    checksumKey: TEST_PAYOS_CHECKSUM_KEY,
    baseUrl: 'https://api-merchant.payos.vn',
    checkoutBaseUrl: 'https://pay.payos.vn/web',
    timeoutMs: 5000,
    returnUrl: 'https://example.com/return',
    cancelUrl: 'https://example.com/cancel',
  });
}

describe('PayosAdapter.verifyWebhook', () => {
  it('verifies a valid PAID webhook and normalizes it into a provider-agnostic event', () => {
    const adapter = createAdapter();
    const payload = buildSanitizedPayosWebhook({
      orderCode: 9_876_543_210_123,
      amount: 150_000,
      reference: 'FT261221999999',
      paymentLinkId: 'link-abc-123',
      transactionDateTime: '2026-12-21 15:30:00',
    });

    const verified = adapter.verifyWebhook(payload);

    expect(verified.kind).toBe('event');
    if (verified.kind !== 'event') throw new Error('Expected event');

    expect(verified.event).toMatchObject({
      provider: 'payos',
      providerEventId: '9876543210123:FT261221999999',
      reference: '9876543210123',
      providerRef: 'link-abc-123',
      transactionRef: 'FT261221999999',
      amount: 150_000,
      currency: 'VND',
      state: 'paid',
    });
    expect(verified.event.occurredAt?.toISOString()).toBe('2026-12-21T08:30:00.000Z');
    expect(verified.event.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  });

  it('produces the same fingerprint regardless of data key order', () => {
    const adapter = createAdapter();
    const payload = buildSanitizedPayosWebhook();
    const reversedData = Object.fromEntries(Object.entries(payload.data).reverse());

    const first = adapter.verifyWebhook(payload);
    const second = adapter.verifyWebhook({ ...payload, data: reversedData });

    expect(first.kind).toBe('event');
    expect(second.kind).toBe('event');
    if (first.kind !== 'event' || second.kind !== 'event') throw new Error('Expected events');
    expect(first.event.fingerprint).toBe(second.event.fingerprint);
  });

  it('distinguishes PayOS connectivity probe webhooks from real transactions', () => {
    const adapter = createAdapter();
    const probe = buildSanitizedPayosProbeWebhook();

    const verified = adapter.verifyWebhook(probe);

    expect(verified).toEqual({
      kind: 'probe',
      provider: 'payos',
      reference: '123',
    });
  });

  it('maps validly signed non-VND or non-00 webhooks to state=unknown instead of paid', () => {
    const adapter = createAdapter();
    const nonVnd = buildSanitizedPayosWebhook({ currency: 'USD' });
    const nonSuccess = buildSanitizedPayosWebhook({ code: '01', desc: 'pending', success: false });

    const first = adapter.verifyWebhook(nonVnd);
    const second = adapter.verifyWebhook(nonSuccess);

    expect(first.kind === 'event' && first.event.state).toBe('unknown');
    expect(second.kind === 'event' && second.event.state).toBe('unknown');
  });

  it('derives a fallback event ID when reference is absent', () => {
    const adapter = createAdapter();
    const payload = buildSanitizedPayosWebhook({
      orderCode: 1_111_222_333_444,
      reference: '',
      paymentLinkId: 'link-no-ref',
      transactionDateTime: '2026-12-21 10:00:00',
    });

    const verified = adapter.verifyWebhook(payload);

    expect(verified.kind).toBe('event');
    if (verified.kind !== 'event') throw new Error('Expected event');
    expect(verified.event.providerEventId).toBe(
      '1111222333444:unreferenced:link-no-ref:00:2026-12-21 10:00:00',
    );
  });

  it('rejects missing, malformed, or wrong signatures', () => {
    const adapter = createAdapter();
    const valid = buildSanitizedPayosWebhook();

    expect(() => adapter.verifyWebhook({ ...valid, signature: undefined })).toThrowError(
      WebhookVerificationError,
    );
    expect(() => adapter.verifyWebhook({ ...valid, signature: 'not-hex' })).toThrowError(
      WebhookVerificationError,
    );
    expect(() => adapter.verifyWebhook({ ...valid, signature: '0'.repeat(64) })).toThrowError(
      WebhookVerificationError,
    );
  });

  it('rejects tampered payload content', () => {
    const adapter = createAdapter();
    const valid = buildSanitizedPayosWebhook({ amount: 100_000 });
    const tampered = {
      ...valid,
      data: { ...valid.data, amount: 1_000_000 },
    };

    try {
      adapter.verifyWebhook(tampered);
      expect.fail('Expected WebhookVerificationError');
    } catch (error) {
      expect(error).toBeInstanceOf(WebhookVerificationError);
      expect((error as WebhookVerificationError).kind).toBe('invalid_signature');
    }
  });

  it('rejects unsigned envelope fields that contradict signed data', () => {
    const adapter = createAdapter();
    const valid = buildSanitizedPayosWebhook({ code: '00', success: true });

    expect(() => adapter.verifyWebhook({ ...valid, code: '99' })).toThrowError(
      WebhookVerificationError,
    );
    expect(() => adapter.verifyWebhook({ ...valid, success: false })).toThrowError(
      WebhookVerificationError,
    );
  });

  it('rejects malformed or incomplete webhook payloads', () => {
    const adapter = createAdapter();

    expect(() => adapter.verifyWebhook(null)).toThrowError(WebhookVerificationError);
    expect(() => adapter.verifyWebhook({ code: '00', data: 'bad' })).toThrowError(
      WebhookVerificationError,
    );

    const missingOrderCode = buildSanitizedPayosWebhook();
    delete missingOrderCode.data.orderCode;
    // Even if re-signed, missing required fields must fail payload validation
    expect(() =>
      adapter.verifyWebhook({
        code: '00',
        data: { amount: 1000, description: 'test', code: '00' },
        signature: '0'.repeat(64),
      }),
    ).toThrowError(WebhookVerificationError);
  });
});
