import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { createLogger } from '@repo/backend';
import { PaymentsRepository } from '@/model/payments.repository';
import { ProviderEventsRepository } from '@/model/provider-events.repository';
import { PaymentsService } from '@/services/payments.service';
import { ProviderEventsService } from '@/services/provider-events.service';
import { RecoveryService } from '@/services/recovery.service';
import { mapLink } from '@/providers/payos/payos.mapper';
import type { PaymentGateway } from '@/services/payments.ports';
import { useTestDb } from '../support/database';

const { db } = useTestDb();
const logger = createLogger({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }, 'payment');
const reference = '1234567890123';
async function setup() {
  const repo = new PaymentsRepository(db);
  const events = new ProviderEventsService(repo, new ProviderEventsRepository(db), logger);
  const orderId = randomUUID();
  const expiresAt = new Date(Date.now() + 300000);
  const { payment } = await repo.createOrFindActive({
    provider: 'payos',
    orderId,
    expectedAttempts: 0,
    providerOrderCode: reference,
    amount: 280000,
    expiresAt,
    providerExpiresAt: new Date(expiresAt.getTime() + 60000),
  });
  await db('payments').update({ next_lookup_at: new Date(0) });
  const data = {
    id: 'link',
    orderCode: Number(reference),
    amount: 280000,
    status: 'PAID',
    amountPaid: 280000,
    amountRemaining: 0,
    transactions: [
      { amount: 280000, reference: 'FT1', transactionDateTime: new Date().toISOString() },
    ],
  };
  const findLink = vi.fn(async () => mapLink(data, 'GET', 'https://pay.example'));
  const gateway: PaymentGateway = {
    provider: 'payos',
    prepareAttempt: vi.fn(),
    createLink: vi.fn(),
    findLink,
    cancelLink: vi.fn(),
  };
  const worker = new RecoveryService(gateway, repo, events, logger);
  const receipt = (await findLink()).receipts![0]!;
  return { repo, events, receipt, worker, payment, findLink, data };
}
it.each(['pending', 'succeeded'])(
  'restores a missing webhook for %s exactly once',
  async (status) => {
    const { worker, receipt, events } = await setup();
    await db('payments').update({ status });
    await Promise.all([worker.runBatch(), worker.runBatch()]);
    const replay = await events.ingest({ ...receipt, fingerprint: 'a'.repeat(64) });
    expect(replay.kind).toBe('duplicate');
    expect(await db('provider_events').pluck('relay_status')).toEqual(['pending']);
    expect(await db('payments').pluck('status')).toEqual(['succeeded']);
    expect(await db('payments').pluck('next_lookup_at')).toEqual([null]);
  },
);
it('completes missing time from a matching lookup without changing event identity', async () => {
  const { worker, receipt, events } = await setup();
  const partial = await events.ingest({ ...receipt, occurredAt: null });
  expect(partial.event.reconciliationStatus).toBe('missing_data');
  await worker.runBatch();
  const rows = await db('provider_events').select('id', 'relay_status', 'occurred_at');
  expect(rows).toEqual([
    { id: partial.event.id, relay_status: 'pending', occurred_at: receipt.occurredAt },
  ]);
});
it('does not relay a PAID total without a unique receipt', async () => {
  const { worker, data, payment, repo } = await setup();
  data.transactions = [];
  await worker.runBatch();
  expect(await db('provider_events').pluck('relay_status')).toEqual(['not_required']);
  expect(await db('reconciliations')).toHaveLength(1);
  expect(await repo.hasUnresolvedReceipt(payment.orderId)).toBe(true);
});
it('rejects a receipt right at the rounded legacy provider deadline', async () => {
  const { events, receipt } = await setup();
  const end = new Date('2026-12-22T12:08:00.500Z');
  await db('payments').update({ expires_at: end, provider_expires_at: null });
  const result = await events.ingest({
    ...receipt,
    occurredAt: new Date('2026-12-22T12:08:00.000Z'),
  });
  expect(result.event.reconciliationReason).toBe('paid_after_expiry');
});

it('does not conflict when a webhook and scheduled lookup race for the same receipt', async () => {
  const { worker, events, receipt } = await setup();
  await Promise.all([
    worker.runBatch(),
    events.ingest({ ...receipt, fingerprint: 'b'.repeat(64) }),
  ]);
  expect(await db('provider_events').select('relay_status', 'conflict_count')).toEqual([
    { relay_status: 'pending', conflict_count: 0 },
  ]);
});
it('rejects mismatched evidence when completing an incomplete webhook', async () => {
  const { worker, events, receipt } = await setup();
  await events.ingest({ ...receipt, amount: 100, occurredAt: null });
  await worker.runBatch();
  expect(await db('provider_events').pluck('relay_status')).toEqual(['not_required']);
  expect(await db('provider_events').pluck('conflict_count')).toEqual([1]);
});
it('uses a complete lookup for a signed receipt lacking currency', async () => {
  const { worker, events, receipt } = await setup();
  await events.ingest({ ...receipt, state: 'unknown', currency: null, payload: { code: '00' } });
  await worker.runBatch();
  expect(await db('provider_events').pluck('relay_status')).toEqual(['pending']);
});

it('serializes simultaneous completion of the same missing receipt', async () => {
  const { events, receipt } = await setup();
  await events.ingest({ ...receipt, occurredAt: null });
  const lookup = { ...receipt, payload: { source: 'lookup' } };
  const results = await Promise.all([events.ingest(lookup), events.ingest(lookup)]);
  expect(results.map((r) => r.kind).sort()).toEqual(['duplicate', 'processed']);
  expect(await db('provider_events').pluck('relay_status')).toEqual(['pending']);
});

it('holds split transfers for review even when their sum matches the order', async () => {
  const { worker, data, payment, repo } = await setup();
  data.transactions = ['FT1', 'FT2'].map((reference) => ({
    amount: 140000,
    reference,
    transactionDateTime: new Date().toISOString(),
  }));
  await worker.runBatch();
  expect(await db('payments').pluck('status')).toEqual(['pending']);
  expect(await db('provider_events').pluck('relay_status')).toEqual(['not_required']);
  expect(await db('reconciliations')).toHaveLength(1);
  expect(await repo.hasUnresolvedReceipt(payment.orderId)).toBe(true);
});

it.each(['EXPIRED', 'CANCELLED'] as const)(
  'forwards a full-amount receipt discovered on a closed %s PayOS link once and blocks new links',
  async (providerStatus) => {
    const { worker, data, payment, repo, events, findLink } = await setup();
    const lateOccurredAt = new Date(payment.providerExpiresAt.getTime() + 120_000);
    data.status = providerStatus;
    data.transactions = [
      {
        amount: 280000,
        reference: 'FT-LATE-CLOSED',
        transactionDateTime: lateOccurredAt.toISOString(),
      },
    ];
    await db('payments').where({ id: payment.id }).update({ status: 'expired' });

    await Promise.all([worker.runBatch(), worker.runBatch()]);

    const rows = await db('provider_events').select(
      'reconciliation_status',
      'reconciliation_reason',
      'next_payment_status',
      'relay_status',
    );
    expect(rows).toEqual([
      {
        reconciliation_status: 'verified',
        reconciliation_reason: 'paid_after_expiry',
        next_payment_status: 'succeeded',
        relay_status: 'pending',
      },
    ]);
    expect(await db('reconciliations')).toHaveLength(0);
    expect(await db('payments').pluck('status')).toEqual(['expired']);
    expect(await db('payments').pluck('next_lookup_at')).toEqual([null]);
    expect(await repo.hasUnresolvedReceipt(payment.orderId)).toBe(true);

    // Late webhook for the same transaction is deduplicated cleanly
    const receipt = (await findLink()).receipts![0]!;
    const replay = await events.ingest({ ...receipt, fingerprint: 'c'.repeat(64) });
    expect(replay.kind).toBe('duplicate');
    expect(await db('provider_events')).toHaveLength(1);

    // Requesting another checkout link for the order is blocked
    const paymentsService = new PaymentsService(repo, worker, logger);
    await expect(
      paymentsService.createCheckout({
        orderId: payment.orderId,
        amount: payment.amount,
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
      }),
    ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    expect(await repo.countByOrderId(payment.orderId)).toBe(1);
  },
);
