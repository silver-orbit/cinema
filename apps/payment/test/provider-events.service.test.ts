import { randomUUID } from 'node:crypto';
import { createLogger } from '@repo/backend';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Payment } from '@/model/payments.model';
import { GatewayError, type PaymentGateway } from '@/services/payments.ports';
import { PaymentsService } from '@/services/payments.service';
import { ProviderEventsService } from '@/services/provider-events.service';
import { preparation } from './fakes/gateway';
import { createFakePaymentsRepository } from './fakes/payments.repository';
import { createFakeProviderEventsRepository } from './fakes/provider-events.repository';

const TEST_LOGGER = createLogger({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }, 'payment');

function buildPendingPayment(
  overrides: Partial<Omit<Payment, 'revision'>> = {},
): Omit<Payment, 'revision'> {
  return {
    id: randomUUID(),
    orderId: randomUUID(),
    amount: 150_000,
    provider: 'payos',
    providerOrderCode: '1234567890123',
    providerRef: 'payos-link-001',
    checkoutUrl: 'https://pay.payos.vn/web/payos-link-001',
    status: 'pending',
    qr: null,
    expiresAt: new Date('2026-12-21T10:15:00.000Z'),
    providerExpiresAt: new Date('2026-12-21T10:16:00.000Z'),
    createdAt: new Date('2026-12-21T10:00:00.000Z'),
    updatedAt: new Date('2026-12-21T10:00:00.000Z'),
    ...overrides,
  };
}

describe('ProviderEventsService', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-21T10:05:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reconciles a sample event independently of HTTP, separates receivedAt from occurredAt, and queues relay', async () => {
    const payment = buildPendingPayment();
    const paymentsRepo = createFakePaymentsRepository([payment]);
    const eventsRepo = createFakeProviderEventsRepository();
    const service = new ProviderEventsService(paymentsRepo, eventsRepo, TEST_LOGGER);

    const occurredAt = new Date('2026-12-21T10:04:30.000Z');
    const result = await service.ingest({
      provider: 'payos',
      providerEventId: '1234567890123:FT001',
      reference: '1234567890123',
      providerRef: 'payos-link-001',
      transactionRef: 'FT001',
      amount: 150_000,
      currency: 'VND',
      state: 'paid',
      occurredAt,
    });

    expect(result.kind).toBe('processed');
    expect(result.payment?.status).toBe('succeeded');
    expect(result.event).toMatchObject({
      paymentId: payment.id,
      orderId: payment.orderId,
      reconciliationStatus: 'verified',
      reconciliationReason: null,
      nextPaymentStatus: 'succeeded',
      relayStatus: 'pending',
    });
    expect(result.event.occurredAt?.toISOString()).toBe('2026-12-21T10:04:30.000Z');
    expect(result.event.receivedAt.toISOString()).toBe('2026-12-21T10:05:00.000Z');

    const pendingRelay = await service.listPendingRelay();
    expect(pendingRelay).toHaveLength(1);
    expect(pendingRelay[0]?.id).toBe(result.event.id);

    const relayed = await service.markRelayed(result.event.id);
    expect(relayed?.relayStatus).toBe('relayed');
    expect(await service.listPendingRelay()).toHaveLength(0);
  });

  it('handles concurrent duplicate deliveries with a single side effect and detects conflicting payloads on same ID', async () => {
    const payment = buildPendingPayment();
    const paymentsRepo = createFakePaymentsRepository([payment]);
    const eventsRepo = createFakeProviderEventsRepository();
    const service = new ProviderEventsService(paymentsRepo, eventsRepo, TEST_LOGGER);

    const eventInput = {
      provider: 'payos' as const,
      providerEventId: '1234567890123:FT-DUP',
      reference: '1234567890123',
      providerRef: 'payos-link-001',
      transactionRef: 'FT-DUP',
      amount: 150_000,
      currency: 'VND',
      state: 'paid' as const,
      occurredAt: new Date('2026-12-21T10:04:00.000Z'),
    };

    const [first, second] = await Promise.all([
      service.ingest(eventInput),
      service.ingest(eventInput),
    ]);

    expect([first.kind, second.kind].sort()).toEqual(['duplicate', 'processed']);
    expect(eventsRepo.events).toHaveLength(1);
    expect(paymentsRepo.payments[0]?.status).toBe('succeeded');

    const conflict = await service.ingest({
      ...eventInput,
      amount: 200_000,
    });

    expect(conflict.kind).toBe('conflict');
    expect(conflict.event.conflictCount).toBe(1);
    expect(conflict.event.lastConflictFingerprint).not.toBe(conflict.event.fingerprint);
    expect(paymentsRepo.payments[0]?.status).toBe('succeeded');
  });

  it('never downgrades succeeded on out-of-order stale events and leaves trace for late extra transfers', async () => {
    const payment = buildPendingPayment();
    const paymentsRepo = createFakePaymentsRepository([payment]);
    const eventsRepo = createFakeProviderEventsRepository();
    const service = new ProviderEventsService(paymentsRepo, eventsRepo, TEST_LOGGER);

    await service.ingest({
      provider: 'payos',
      providerEventId: '1234567890123:FT-PAID',
      reference: '1234567890123',
      providerRef: 'payos-link-001',
      transactionRef: 'FT-PAID',
      amount: 150_000,
      currency: 'VND',
      state: 'paid',
      occurredAt: new Date('2026-12-21T10:04:00.000Z'),
    });

    const staleExpired = await service.ingest({
      provider: 'payos',
      providerEventId: '1234567890123:STALE-EXP',
      reference: '1234567890123',
      providerRef: 'payos-link-001',
      transactionRef: null,
      amount: 0,
      currency: 'VND',
      state: 'expired',
      occurredAt: new Date('2026-12-21T10:03:00.000Z'),
    });

    expect(staleExpired.kind).toBe('processed');
    expect(staleExpired.event.reconciliationStatus).toBe('ignored_stale');
    expect(staleExpired.event.reconciliationReason).toBe('already_succeeded');
    expect(paymentsRepo.payments[0]?.status).toBe('succeeded');

    const extraLateTransfer = await service.ingest({
      provider: 'payos',
      providerEventId: '1234567890123:FT-SECOND',
      reference: '1234567890123',
      providerRef: 'payos-link-001',
      transactionRef: 'FT-SECOND',
      amount: 150_000,
      currency: 'VND',
      state: 'paid',
      occurredAt: new Date('2026-12-21T10:10:00.000Z'),
    });

    expect(extraLateTransfer.kind).toBe('processed');
    expect(extraLateTransfer.event.reconciliationStatus).toBe('needs_reconciliation');
    expect(extraLateTransfer.event.reconciliationReason).toBe('late_payment_after_succeeded');
    expect(extraLateTransfer.event.relayStatus).toBe('not_required');
  });

  it('distinguishes missing_data, partial_payment, amount_mismatch, provider_ref_mismatch, and payment_not_found', async () => {
    const payment = buildPendingPayment({ amount: 150_000 });
    const paymentsRepo = createFakePaymentsRepository([payment]);
    const eventsRepo = createFakeProviderEventsRepository();
    const service = new ProviderEventsService(paymentsRepo, eventsRepo, TEST_LOGGER);

    const missingData = await service.ingest({
      provider: 'payos',
      providerEventId: '1234567890123:NO-REF',
      reference: '1234567890123',
      providerRef: null,
      transactionRef: null,
      amount: 150_000,
      currency: 'VND',
      state: 'paid',
      occurredAt: null,
    });
    expect(missingData.event.reconciliationStatus).toBe('missing_data');

    const partial = await service.ingest({
      provider: 'payos',
      providerEventId: '1234567890123:PARTIAL',
      reference: '1234567890123',
      providerRef: 'payos-link-001',
      transactionRef: 'FT-PART',
      amount: 50_000,
      currency: 'VND',
      state: 'paid',
      occurredAt: new Date('2026-12-21T10:04:00.000Z'),
    });
    expect(partial.event.reconciliationStatus).toBe('partial_payment');
    expect(partial.event.reconciliationReason).toBe('partial_amount');

    const overpaid = await service.ingest({
      provider: 'payos',
      providerEventId: '1234567890123:OVER',
      reference: '1234567890123',
      providerRef: 'payos-link-001',
      transactionRef: 'FT-OVER',
      amount: 300_000,
      currency: 'VND',
      state: 'paid',
      occurredAt: new Date('2026-12-21T10:04:00.000Z'),
    });
    expect(overpaid.event.reconciliationStatus).toBe('needs_reconciliation');
    expect(overpaid.event.reconciliationReason).toBe('amount_mismatch');

    const wrongRef = await service.ingest({
      provider: 'payos',
      providerEventId: '1234567890123:WRONG-LINK',
      reference: '1234567890123',
      providerRef: 'different-link-id',
      transactionRef: 'FT-WRONG',
      amount: 150_000,
      currency: 'VND',
      state: 'paid',
      occurredAt: new Date('2026-12-21T10:04:00.000Z'),
    });
    expect(wrongRef.event.reconciliationStatus).toBe('needs_reconciliation');
    expect(wrongRef.event.reconciliationReason).toBe('provider_ref_mismatch');

    const notFound = await service.ingest({
      provider: 'payos',
      providerEventId: '9999999999999:UNKNOWN',
      reference: '9999999999999',
      providerRef: 'unknown-link',
      transactionRef: 'FT-UNKNOWN',
      amount: 150_000,
      currency: 'VND',
      state: 'paid',
      occurredAt: new Date('2026-12-21T10:04:00.000Z'),
    });
    expect(notFound.event.reconciliationStatus).toBe('needs_reconciliation');
    expect(notFound.event.reconciliationReason).toBe('payment_not_found');

    expect(eventsRepo.reconciliations.map((item) => item.reason)).toEqual([
      'incomplete_event_data',
      'partial_amount',
      'amount_mismatch',
      'provider_ref_mismatch',
      'payment_not_found',
    ]);
    expect(paymentsRepo.payments[0]?.status).toBe('pending');
  });

  it('recovers when createCheckout timed out before saving link metadata and webhook arrives first', async () => {
    const paymentsRepo = createFakePaymentsRepository();
    const eventsRepo = createFakeProviderEventsRepository();
    const orderId = randomUUID();
    let createdRef = '';

    const gateway: PaymentGateway = {
      ...preparation,
      provider: 'payos',
      async createLink(input) {
        createdRef = input.reference;
        throw new GatewayError('timeout', 'Simulated timeout after PayOS created link');
      },
      async findLink(reference) {
        return {
          reference,
          providerRef: 'payos-link-after-timeout',
          amount: 120_000,
          amountPaid: 120_000,
          amountRemaining: 0,
          state: 'paid',
          checkoutUrl: 'https://pay.payos.vn/web/payos-link-after-timeout',
        };
      },
    };

    const paymentsService = new PaymentsService(paymentsRepo, gateway, TEST_LOGGER);
    const eventsService = new ProviderEventsService(paymentsRepo, eventsRepo, TEST_LOGGER);

    await expect(
      paymentsService.createCheckout({
        orderId,
        amount: 120_000,
        expiresAt: '2026-12-21T10:15:00.000Z',
      }),
    ).rejects.toMatchObject({ code: 'GATEWAY_TIMEOUT' });

    expect(paymentsRepo.payments[0]?.providerRef).toBeNull();
    expect(paymentsRepo.payments[0]?.checkoutUrl).toBeNull();

    const webhookResult = await eventsService.ingest({
      provider: 'payos',
      providerEventId: `${createdRef}:FT-TIMEOUT`,
      reference: createdRef,
      providerRef: 'payos-link-after-timeout',
      transactionRef: 'FT-TIMEOUT',
      amount: 120_000,
      currency: 'VND',
      state: 'paid',
      occurredAt: new Date('2026-12-21T10:05:00.000Z'),
    });

    expect(webhookResult.kind).toBe('processed');
    expect(webhookResult.payment?.status).toBe('succeeded');
    expect(webhookResult.payment?.providerRef).toBe('payos-link-after-timeout');

    const retryCheckout = await paymentsService.createCheckout({
      orderId,
      amount: 120_000,
      expiresAt: '2026-12-21T10:15:00.000Z',
    });
    expect(retryCheckout.status).toBe('succeeded');
    expect(retryCheckout.checkoutUrl).toBe('https://pay.payos.vn/web/payos-link-after-timeout');
  });

  it('rolls back partial writes on mid-transaction failure and succeeds cleanly on retry', async () => {
    const payment = buildPendingPayment();
    const paymentsRepo = createFakePaymentsRepository([payment]);
    const eventsRepo = createFakeProviderEventsRepository();
    const service = new ProviderEventsService(paymentsRepo, eventsRepo, TEST_LOGGER);

    vi.spyOn(eventsRepo, 'updateReconciliation').mockRejectedValueOnce(
      new Error('Simulated DB write failure after payment transition'),
    );

    const input = {
      provider: 'payos' as const,
      providerEventId: '1234567890123:FT-ROLLBACK',
      reference: '1234567890123',
      providerRef: 'payos-link-001',
      transactionRef: 'FT-ROLLBACK',
      amount: 150_000,
      currency: 'VND',
      state: 'paid' as const,
      occurredAt: new Date('2026-12-21T10:04:00.000Z'),
    };

    await expect(service.ingest(input)).rejects.toThrow(
      'Simulated DB write failure after payment transition',
    );

    expect(eventsRepo.events).toHaveLength(0);
    expect(paymentsRepo.payments[0]?.status).toBe('pending');

    const retried = await service.ingest(input);
    expect(retried.kind).toBe('processed');
    expect(retried.payment?.status).toBe('succeeded');
    expect(eventsRepo.events).toHaveLength(1);
  });
});

it.each([
  ['10:15:00.000', true],
  ['10:15:59.999', true],
  ['10:16:00.000', false],
  ['10:16:00.001', false],
] as const)(
  'forwards full-amount payment at %s to Core and keeps pending status once past provider deadline',
  async (time, onTime) => {
    const payment = buildPendingPayment();
    const payments = createFakePaymentsRepository([payment]);
    const events = createFakeProviderEventsRepository();
    const service = new ProviderEventsService(
      payments,
      events,
      TEST_LOGGER,
      () => new Date('2026-12-21T10:16:30Z'),
    );
    const { event } = await service.ingest({
      provider: 'payos',
      providerEventId: '1234567890123:FT-GRACE',
      reference: payment.providerOrderCode,
      providerRef: payment.providerRef,
      transactionRef: 'FT-GRACE',
      amount: payment.amount,
      currency: 'VND',
      state: 'paid',
      occurredAt: new Date(`2026-12-21T${time}Z`),
    });
    expect(event.reconciliationStatus).toBe('verified');
    expect(event.reconciliationReason).toBe(onTime ? null : 'paid_after_expiry');
    expect(event.nextPaymentStatus).toBe('succeeded');
    expect(event.relayStatus).toBe('pending');
    expect(events.reconciliations).toHaveLength(0);
    expect(payments.payments[0]?.status).toBe(onTime ? 'succeeded' : 'pending');
  },
);

it.each([
  ['expired', '2026-12-21T10:14:00.000Z', 'late_payment_after_terminal'],
  ['failed', '2026-12-21T10:14:00.000Z', 'late_payment_after_terminal'],
  ['expired', '2026-12-21T10:20:00.000Z', 'paid_after_expiry'],
] as const)(
  'forwards full-amount late payment on a closed %s attempt while a newer attempt is pending and deduplicates replays',
  async (closedStatus, occurredAt, expectedReason) => {
    const orderId = randomUUID();
    const closed = buildPendingPayment({
      orderId,
      status: closedStatus,
      providerOrderCode: '1234567890001',
      providerRef: 'payos-link-old',
    });
    const active = buildPendingPayment({
      orderId,
      status: 'pending',
      providerOrderCode: '1234567890002',
      providerRef: 'payos-link-new',
    });
    const payments = createFakePaymentsRepository([closed, active]);
    const events = createFakeProviderEventsRepository();
    const service = new ProviderEventsService(payments, events, TEST_LOGGER);

    const payload = {
      provider: 'payos' as const,
      providerEventId: '1234567890001:FT-LATE',
      reference: closed.providerOrderCode,
      providerRef: closed.providerRef,
      transactionRef: 'FT-LATE',
      amount: closed.amount,
      currency: 'VND',
      state: 'paid' as const,
      occurredAt: new Date(occurredAt),
    };

    const first = await service.ingest(payload);
    expect(first.kind).toBe('processed');
    expect(first.event).toMatchObject({
      paymentId: closed.id,
      orderId,
      reconciliationStatus: 'verified',
      reconciliationReason: expectedReason,
      nextPaymentStatus: 'succeeded',
      relayStatus: 'pending',
    });
    expect(payments.payments[0]?.status).toBe(closedStatus);
    expect(payments.payments[1]?.status).toBe('pending');
    expect(events.reconciliations).toHaveLength(0);

    const replay = await service.ingest(payload);
    expect(replay.kind).toBe('duplicate');
    expect(events.events).toHaveLength(1);
    expect(await service.listPendingRelay()).toHaveLength(1);
  },
);

it('still opens reconciliation for a second transfer on a succeeded or closed link and for wrong amounts on closed links', async () => {
  const succeeded = buildPendingPayment({
    providerOrderCode: '1234567890010',
    providerRef: 'payos-link-ok',
  });
  const expired = buildPendingPayment({
    status: 'expired',
    providerOrderCode: '1234567890011',
    providerRef: 'payos-link-exp',
  });
  const payments = createFakePaymentsRepository([succeeded, expired]);
  const events = createFakeProviderEventsRepository();
  const service = new ProviderEventsService(payments, events, TEST_LOGGER);

  await service.ingest({
    provider: 'payos',
    providerEventId: '1234567890010:FT-1',
    reference: succeeded.providerOrderCode,
    providerRef: succeeded.providerRef,
    transactionRef: 'FT-1',
    amount: succeeded.amount,
    currency: 'VND',
    state: 'paid',
    occurredAt: new Date('2026-12-21T10:04:00.000Z'),
  });

  // Second transfer on the succeeded link arriving after providerExpiresAt must still go to reconciliation
  const secondAfterExpiry = await service.ingest({
    provider: 'payos',
    providerEventId: '1234567890010:FT-2',
    reference: succeeded.providerOrderCode,
    providerRef: succeeded.providerRef,
    transactionRef: 'FT-2',
    amount: succeeded.amount,
    currency: 'VND',
    state: 'paid',
    occurredAt: new Date('2026-12-21T10:25:00.000Z'),
  });
  expect(secondAfterExpiry.event).toMatchObject({
    reconciliationStatus: 'needs_reconciliation',
    reconciliationReason: 'late_payment_after_succeeded',
    relayStatus: 'not_required',
  });

  // Underpayment on a closed link still opens reconciliation
  const shortOnExpired = await service.ingest({
    provider: 'payos',
    providerEventId: '1234567890011:FT-SHORT',
    reference: expired.providerOrderCode,
    providerRef: expired.providerRef,
    transactionRef: 'FT-SHORT',
    amount: 50_000,
    currency: 'VND',
    state: 'paid',
    occurredAt: new Date('2026-12-21T10:25:00.000Z'),
  });
  expect(shortOnExpired.event).toMatchObject({
    reconciliationStatus: 'needs_reconciliation',
    reconciliationReason: 'late_payment_after_terminal',
    relayStatus: 'not_required',
  });

  expect(events.reconciliations).toHaveLength(2);
});
