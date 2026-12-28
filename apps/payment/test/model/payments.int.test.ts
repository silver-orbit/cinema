import { PaymentOrderExpiredException } from '@/payments.errors';
import { FakeGateway, preparation, referenceFor } from '../fakes/gateway';
import {
  buildSanitizedPayosWebhook,
  TEST_PAYOS_CHECKSUM_KEY,
} from '../fixtures/payos-webhook.fixtures';
import { PaymentsRepository } from '@/model/payments.repository';
import { ProviderEventsRepository } from '@/model/provider-events.repository';
import { PayosAdapter } from '@/providers/payos';
import { GatewayError, type PaymentGateway } from '@/services/payments.ports';
import { PaymentsService } from '@/services/payments.service';
import { ProviderEventsService } from '@/services/provider-events.service';
import { randomUUID } from 'node:crypto';
import { createLogger } from '@repo/backend';
import { createDb } from '@repo/backend/database';
import { describe, expect, it, vi } from 'vitest';
import * as deadlineMigration from '@/db/migrations/20261222000300_add_provider_deadline';
import * as initMigration from '@/db/migrations/20261129000000_create_payments';
import * as payosColumnsMigration from '@/db/migrations/20261217000000_add_payos_checkout_columns';
import * as expandEventsMigration from '@/db/migrations/20261221232000_expand_provider_events';

import { useTestDb } from '../support/database';

const { db, url } = useTestDb();

const TEST_LOGGER = createLogger({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }, 'payment');

function createDeferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function futureIso(minutesFromNow = 15): string {
  return new Date(Date.now() + minutesFromNow * 60_000).toISOString();
}

function pastDate(minutesAgo = 5): Date {
  return new Date(Date.now() - minutesAgo * 60_000);
}

describe('payments PostgreSQL integration', () => {
  it('enforces payments_status_check constraint and pre-checks legacy status values before migration', async () => {
    await expect(
      db('payments').insert({
        order_id: randomUUID(),
        amount: 150_000,
        provider: 'mock',
        status: 'processing',
        expires_at: new Date(futureIso(15)),
      }),
    ).rejects.toMatchObject({ code: '23514' });

    const legacySchema = `payment_legacy_${randomUUID().replaceAll('-', '')}`;
    const legacyDb = createDb(legacySchema, {
      DATABASE_URL: url,
      DB_STATEMENT_TIMEOUT_MS: 5000,
    });

    try {
      await legacyDb.raw('CREATE SCHEMA IF NOT EXISTS ??', [legacySchema]);
      await initMigration.up(legacyDb);
      await legacyDb('payments').insert({
        order_id: randomUUID(),
        amount: 100_000,
        provider: 'mock',
        status: 'legacy_invalid',
        expires_at: new Date(futureIso(15)),
      });

      await expect(payosColumnsMigration.up(legacyDb)).rejects.toThrow(
        /payments_status_check.*legacy_invalid/,
      );
    } finally {
      await legacyDb.raw('DROP SCHEMA IF EXISTS ?? CASCADE', [legacySchema]);
      await legacyDb.destroy();
    }
  });

  it('does not reserve from stale history when another attempt has already finished', async () => {
    const repository = new PaymentsRepository(db);
    const gateway = new FakeGateway();
    const service = new PaymentsService(repository, gateway, TEST_LOGGER);
    const input = { orderId: randomUUID(), amount: 100, expiresAt: futureIso(5) };
    const reserve = repository.createOrFindActive.bind(repository);
    const entered = createDeferred(),
      release = createDeferred();
    vi.spyOn(repository, 'createOrFindActive').mockImplementationOnce(async (data) => {
      entered.resolve();
      await release.promise;
      return reserve(data);
    });
    const delayed = service.createCheckout({ ...input, expiresAt: futureIso(15) });
    await entered.promise;
    try {
      const first = await service.createCheckout(input);
      await repository.settlePending(first.paymentId, 'mock', 'failed');
    } finally {
      release.resolve();
    }
    await expect(delayed).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    expect(await repository.countByOrderId(input.orderId)).toBe(1);
  });

  it('converges on a single active payment row across concurrent retries and timeout recovery', async () => {
    const repository = new PaymentsRepository(db);
    const gateway = new FakeGateway();
    const service = new PaymentsService(repository, gateway, TEST_LOGGER);
    const orderId = randomUUID();
    const expiresAt = futureIso(15);

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        service.createCheckout({ orderId, amount: 150_000, expiresAt }),
      ),
    );

    const first = results[0]!;
    for (const item of results) {
      expect(item).toEqual(first);
    }
    expect(await repository.countByOrderId(orderId)).toBe(1);

    // Timeout on initial call followed by retry reconciliation against Postgres.
    const timeoutOrderId = randomUUID();
    let shouldTimeout = true;
    const backingFake = new FakeGateway();
    const flakyGateway: PaymentGateway = {
      ...preparation,
      async createLink(input) {
        const created = await backingFake.createLink(input);
        if (shouldTimeout) {
          throw new GatewayError('timeout', 'Simulated timeout after provider creation');
        }
        return created;
      },
      findLink: (code) => backingFake.findLink(code),
    };
    const flakyService = new PaymentsService(
      repository,
      flakyGateway,

      TEST_LOGGER,
    );

    await expect(
      flakyService.createCheckout({
        orderId: timeoutOrderId,
        amount: 200_000,
        expiresAt,
      }),
    ).rejects.toThrow('Payment provider timed out');

    shouldTimeout = false;
    const recovered = await flakyService.createCheckout({
      orderId: timeoutOrderId,
      amount: 200_000,
      expiresAt,
    });

    expect(recovered.status).toBe('pending');
    expect(await repository.countByOrderId(timeoutOrderId)).toBe(1);
    const persisted = await repository.findById(recovered.paymentId);
    expect(persisted?.providerRef).toBe(`fake_${referenceFor(timeoutOrderId, 0)}`);
  });

  it('keeps the stored qr when a later attachProviderLink provides none', async () => {
    const repository = new PaymentsRepository(db);
    const orderId = randomUUID();
    const qr = {
      format: 'vietqr' as const,
      data: '0002010102123857EMV',
      bankBin: '970422',
      accountNumber: '1234567890',
      accountName: 'CVA CINEMA',
      transferNote: 'DH7890123',
    };

    const { payment } = await repository.createOrFindActive({
      expectedAttempts: 0,
      orderId,
      amount: 150_000,
      provider: 'mock',
      providerOrderCode: referenceFor(orderId, 0),
      expiresAt: new Date(futureIso(15)),
      providerExpiresAt: new Date(futureIso(15)),
    });

    const attached = await repository.attachProviderLink({
      id: payment.id,
      revision: payment.revision,
      providerRef: 'remote_ref_qr',
      checkoutUrl: 'https://example.org/first_url',
      status: 'pending',
      updatedAt: new Date(),
      qr,
    });
    expect(attached?.qr).toEqual(qr);

    // A lookup-path attach without qr must not wipe the stored payload.
    const reattached = await repository.attachProviderLink({
      id: payment.id,
      revision: attached!.revision,
      providerRef: 'remote_ref_qr',
      checkoutUrl: 'https://example.org/lookup_url',
      status: 'pending',
      updatedAt: new Date(),
    });
    expect(reattached?.checkoutUrl).toBe('https://example.org/lookup_url');
    expect(reattached?.qr).toEqual(qr);
  });

  it('clears the stored qr when the link is cleared or the status changes', async () => {
    const repository = new PaymentsRepository(db);
    const orderId = randomUUID();
    const qr = {
      format: 'url' as const,
      data: 'https://example.org/qr',
      bankBin: null,
      accountNumber: null,
      accountName: null,
      transferNote: null,
    };

    const { payment } = await repository.createOrFindActive({
      expectedAttempts: 0,
      orderId,
      amount: 150_000,
      provider: 'mock',
      providerOrderCode: referenceFor(orderId, 0),
      expiresAt: new Date(futureIso(15)),
      providerExpiresAt: new Date(futureIso(15)),
    });
    const withQr = await repository.attachProviderLink({
      id: payment.id,
      revision: payment.revision,
      providerRef: 'remote_ref_qr',
      checkoutUrl: 'https://example.org/first_url',
      status: 'pending',
      updatedAt: new Date(),
      qr,
    });
    expect(withQr?.qr).toEqual(qr);

    const cleared = await repository.attachProviderLink({
      id: payment.id,
      revision: withQr!.revision,
      providerRef: 'remote_ref_qr',
      checkoutUrl: null,
      status: 'pending',
      updatedAt: new Date(),
      qr,
    });
    expect(cleared?.qr).toBeNull();

    const relinked = await repository.attachProviderLink({
      id: payment.id,
      revision: cleared!.revision,
      providerRef: 'remote_ref_qr',
      checkoutUrl: 'https://example.org/second_url',
      status: 'pending',
      updatedAt: new Date(),
      qr,
    });
    expect(relinked?.qr).toEqual(qr);
    const settled = await repository.updateStatus({
      id: payment.id,
      revision: relinked!.revision,
      status: 'failed',
      updatedAt: new Date(),
    });
    expect(settled?.qr).toBeNull();
    expect(settled?.checkoutUrl).toBeNull();
  });

  it('retains a verified late settlement when another lookup records an uncertain result first', async () => {
    const repository = new PaymentsRepository(db);
    const gateway = new FakeGateway();
    const service = new PaymentsService(repository, gateway, TEST_LOGGER);
    const input = { orderId: randomUUID(), amount: 100, expiresAt: futureIso(5) };
    const { paymentId } = await service.createCheckout(input);
    const current = (await repository.findById(paymentId))!;
    const link = (await gateway.findLink(current.providerOrderCode!))!;
    const entered = createDeferred(),
      release = createDeferred();
    const find = vi
      .spyOn(gateway, 'findLink')
      .mockImplementationOnce(async () => {
        entered.resolve();
        await release.promise;
        return { ...link, state: 'paid', amountPaid: 100, amountRemaining: 0 };
      })
      .mockResolvedValueOnce({ ...link, state: 'unknown' });
    const paid = service.createCheckout(input);
    await entered.promise;
    try {
      await expect(service.createCheckout(input)).rejects.toMatchObject({
        code: 'SERVICE_UNAVAILABLE',
      });
    } finally {
      release.resolve();
    }
    await expect(paid).resolves.toMatchObject({ status: 'succeeded', paymentId });
    expect(find).toHaveBeenCalledTimes(2);
    expect(await repository.findById(paymentId)).toMatchObject({ status: 'succeeded' });
  });

  it('rejects a stale pending write after another lookup clears a previously cached link', async () => {
    const repository = new PaymentsRepository(db);
    const gateway = new FakeGateway();
    const service = new PaymentsService(repository, gateway, TEST_LOGGER);
    const input = { orderId: randomUUID(), amount: 100, expiresAt: futureIso(5) };
    const { paymentId } = await service.createCheckout(input);
    const before = (await repository.findById(paymentId))!;
    const original = (await gateway.findLink(before.providerOrderCode!))!;
    vi.spyOn(gateway, 'findLink').mockResolvedValueOnce({
      ...original,
      state: 'in_progress',
      amountPaid: 20,
    });
    await expect(service.createCheckout(input)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(
      await repository.attachProviderLink({
        id: paymentId,
        revision: before.revision,
        providerRef: original.providerRef,
        checkoutUrl: original.checkoutUrl,
        status: 'pending',
        updatedAt: new Date(),
      }),
    ).toBeNull();
    expect(await repository.findById(paymentId)).toMatchObject({
      status: 'pending',
      checkoutUrl: null,
    });
    expect(await repository.countByOrderId(input.orderId)).toBe(1);
  });

  it('prevents a late attachProviderLink(pending) from overwriting a concurrent succeeded update', async () => {
    const repository = new PaymentsRepository(db);
    const orderId = randomUUID();
    const reference = referenceFor(orderId, 0);
    const expiresAtDate = new Date(futureIso(15));

    const { payment } = await repository.createOrFindActive({
      expectedAttempts: 0,
      orderId,
      amount: 150_000,
      provider: 'mock',
      providerOrderCode: reference,
      expiresAt: expiresAtDate,
      providerExpiresAt: expiresAtDate,
    });

    const enteredLookupA = createDeferred();
    const releaseLookupA = createDeferred();

    const gatewayA: PaymentGateway = {
      ...preparation,
      createLink: vi.fn(),
      async findLink(code) {
        enteredLookupA.resolve();
        await releaseLookupA.promise;
        return {
          providerRef: 'remote_same_ref',
          reference: code,
          amount: 150_000,
          amountPaid: 0,
          amountRemaining: 150_000,
          state: 'pending',

          checkoutUrl: 'https://example.org/stale_pending_url',
        };
      },
    };

    const gatewayB: PaymentGateway = {
      ...preparation,
      createLink: vi.fn(),
      async findLink(code) {
        return {
          providerRef: 'remote_same_ref',
          reference: code,
          amount: 150_000,
          amountPaid: 150_000,
          amountRemaining: 0,
          state: 'paid',

          checkoutUrl: 'https://example.org/final_paid_url',
        };
      },
    };

    const serviceA = new PaymentsService(repository, gatewayA, TEST_LOGGER);
    const serviceB = new PaymentsService(repository, gatewayB, TEST_LOGGER);
    const input = { orderId, amount: 150_000, expiresAt: expiresAtDate.toISOString() };

    const promiseA = serviceA.createCheckout(input);
    await enteredLookupA.promise;

    // Request B settles `succeeded` while Request A is suspended in HTTP lookup (no row lock held).
    const resultB = await serviceB.createCheckout(input);
    expect(resultB).toEqual({
      paymentId: payment.id,
      status: 'succeeded',
      checkoutUrl: 'https://example.org/final_paid_url',
      qr: null,
    });

    releaseLookupA.resolve();
    const resultA = await promiseA;

    expect(resultA).toEqual({
      paymentId: payment.id,
      status: 'succeeded',
      checkoutUrl: 'https://example.org/final_paid_url',
      qr: null,
    });

    const persisted = await repository.findById(payment.id);
    expect(persisted?.status).toBe('succeeded');
    expect(persisted?.checkoutUrl).toBe('https://example.org/final_paid_url');
    expect(await repository.countByOrderId(orderId)).toBe(1);
  });

  it('prevents a late updateStatus(expired) from overwriting succeeded or spawning a new attempt', async () => {
    const repository = new PaymentsRepository(db);
    const orderId = randomUUID();
    const reference = referenceFor(orderId, 0);
    const createdAt = pastDate(20);
    const expiredAt = pastDate(5);

    const { payment } = await repository.createOrFindActive({
      expectedAttempts: 0,
      orderId,
      amount: 180_000,
      provider: 'mock',
      providerOrderCode: reference,
      expiresAt: new Date(futureIso(15)),
      providerExpiresAt: new Date(futureIso(15)),
    });
    await db('payments').where({ id: payment.id }).update({
      created_at: createdAt,
      expires_at: expiredAt,
      provider_expires_at: expiredAt,
      provider_ref: 'remote_ref_1',
      checkout_url: 'https://example.org/remote_ref_1',
    });

    const enteredLookupA = createDeferred();
    const releaseLookupA = createDeferred();
    const createSpyA = vi.fn<PaymentGateway['createLink']>();

    const gatewayA: PaymentGateway = {
      ...preparation,
      createLink: createSpyA,
      async findLink(code) {
        enteredLookupA.resolve();
        await releaseLookupA.promise;
        return {
          providerRef: 'remote_ref_1',
          reference: code,
          amount: 180_000,
          amountPaid: 0,
          amountRemaining: 180_000,
          state: 'expired',

          checkoutUrl: 'https://example.org/remote_ref_1',
        };
      },
    };

    const gatewayB: PaymentGateway = {
      ...preparation,
      createLink: vi.fn(),
      async findLink(code) {
        return {
          providerRef: 'remote_ref_1',
          reference: code,
          amount: 180_000,
          amountPaid: 180_000,
          amountRemaining: 0,
          state: 'paid',

          checkoutUrl: 'https://example.org/remote_ref_1',
        };
      },
    };

    const serviceA = new PaymentsService(repository, gatewayA, TEST_LOGGER);
    const serviceB = new PaymentsService(repository, gatewayB, TEST_LOGGER);
    const retryInput = { orderId, amount: 180_000, expiresAt: futureIso(15) };

    const promiseA = serviceA.createCheckout(retryInput);
    await enteredLookupA.promise;

    // Reconciliation can record the receipt, but neither request may return a closed link.
    await expect(serviceB.createCheckout(retryInput)).rejects.toBeInstanceOf(
      PaymentOrderExpiredException,
    );
    releaseLookupA.resolve();
    await expect(promiseA).rejects.toBeInstanceOf(PaymentOrderExpiredException);
    expect(createSpyA).not.toHaveBeenCalled();
    expect(await repository.countByOrderId(orderId)).toBe(1);

    const persisted = await repository.findById(payment.id);
    expect(persisted?.status).toBe('succeeded');
  });
});

it('keeps legacy provider deadlines through migration and guards rollback', async () => {
  const repository = new PaymentsRepository(db);
  const service = new PaymentsService(repository, new FakeGateway(), TEST_LOGGER);
  const expiresAt = futureIso(5);
  const { paymentId } = await service.createCheckout({
    orderId: randomUUID(),
    amount: 280_000,
    expiresAt,
  });
  await expect(db.transaction(deadlineMigration.down)).rejects.toThrow('Cannot discard');
  await db.transaction(async (trx) => {
    await trx('payments').update({ provider_expires_at: null });
    await deadlineMigration.down(trx);
    await deadlineMigration.up(trx);
    const payment = await new PaymentsRepository(trx).findById(paymentId);
    expect(payment?.providerExpiresAt.toISOString()).toBe(expiresAt);
  });
  await expect(
    db('payments').update({ provider_expires_at: db.raw("expires_at + interval '61 seconds'") }),
  ).rejects.toMatchObject({ code: '23514' });
});

function createPayosTestAdapter() {
  return new PayosAdapter({
    clientId: 'test-client-id',
    apiKey: 'test-api-key',
    checksumKey: TEST_PAYOS_CHECKSUM_KEY,
    baseUrl: 'https://api-merchant.payos.vn',
    checkoutBaseUrl: 'https://pay.payos.vn/web',
    timeoutMs: 5000,
    returnUrl: 'https://cinema.local/return',
    cancelUrl: 'https://cinema.local/cancel',
  });
}

describe('provider events & PayOS webhook reconciliation PostgreSQL integration', () => {
  it('backfills legacy provider_events rows and supports clean migration rollback/re-apply', async () => {
    const migSchema = `payment_events_mig_${randomUUID().replaceAll('-', '')}`;
    const migDb = createDb(migSchema, {
      DATABASE_URL: url,
      DB_STATEMENT_TIMEOUT_MS: 5000,
    });

    try {
      await migDb.raw('CREATE SCHEMA IF NOT EXISTS ??', [migSchema]);
      await initMigration.up(migDb);
      await payosColumnsMigration.up(migDb);
      await migDb('provider_events').insert({
        id: 'legacy-evt-001',
        provider: 'payos',
        payload: { orderCode: 1001 },
      });

      await migDb.transaction(expandEventsMigration.up);
      const upgraded = await migDb('provider_events').where({ id: 'legacy-evt-001' }).first();
      expect(upgraded).toMatchObject({
        id: 'legacy-evt-001',
        provider: 'payos',
        provider_event_id: 'legacy-evt-001',
        fingerprint: null,
        event_state: 'unknown',
        reconciliation_status: 'needs_reconciliation',
        relay_status: 'not_required',
        conflict_count: 0,
      });

      await expect(migDb.transaction(expandEventsMigration.down)).rejects.toThrow(
        'Cannot downgrade',
      );
      await migDb('provider_events').del();
      await migDb.transaction(expandEventsMigration.down);
      await migDb.transaction(expandEventsMigration.up);
    } finally {
      await migDb.raw('DROP SCHEMA IF EXISTS ?? CASCADE', [migSchema]);
      await migDb.destroy();
    }
  });

  it('deduplicates concurrent deliveries across two PostgreSQL connections with a single side effect and detects conflicting payloads', async () => {
    const { rows } = await db.raw<{ rows: { schema: string }[] }>(
      'SELECT current_schema() AS schema',
    );
    const currentSchema = rows[0]!.schema;
    const secondDb = createDb(currentSchema, {
      DATABASE_URL: url,
      DB_STATEMENT_TIMEOUT_MS: 5000,
    });

    try {
      const repoA = new PaymentsRepository(db);
      const eventsRepoA = new ProviderEventsRepository(db);
      const serviceA = new ProviderEventsService(repoA, eventsRepoA, TEST_LOGGER);

      const repoB = new PaymentsRepository(secondDb);
      const eventsRepoB = new ProviderEventsRepository(secondDb);
      const serviceB = new ProviderEventsService(repoB, eventsRepoB, TEST_LOGGER);

      const adapter = createPayosTestAdapter();
      const orderId = randomUUID();
      const orderCode = 1_555_666_777_888;
      const { payment } = await repoA.createOrFindActive({
        expectedAttempts: 0,
        orderId,
        amount: 165_000,
        provider: 'payos',
        providerOrderCode: String(orderCode),
        expiresAt: new Date(futureIso(15)),
        providerExpiresAt: new Date(futureIso(15)),
      });
      await repoA.attachProviderLink({
        id: payment.id,
        revision: payment.revision,
        providerRef: 'payos-link-concurrent-1',
        checkoutUrl: 'https://pay.payos.vn/web/payos-link-concurrent-1',
        status: 'pending',
        updatedAt: new Date(),
      });

      const webhookBody = buildSanitizedPayosWebhook({
        orderCode,
        amount: 165_000,
        reference: 'TF261221CONC01',
        paymentLinkId: 'payos-link-concurrent-1',
        transactionDateTime: '2026-12-21 15:30:00',
      });
      const verified = adapter.verifyWebhook(webhookBody);

      const [resA, resB] = await Promise.all([
        serviceA.handleVerifiedWebhook(verified),
        serviceB.handleVerifiedWebhook(verified),
      ]);

      expect([resA.kind, resB.kind].sort()).toEqual(['duplicate', 'processed']);
      const persistedPayment = await repoA.findById(payment.id);
      expect(persistedPayment?.status).toBe('succeeded');

      const storedEvents = await eventsRepoA.listByPaymentId(payment.id);
      expect(storedEvents).toHaveLength(1);
      expect(storedEvents[0]).toMatchObject({
        provider: 'payos',
        providerEventId: `${orderCode}:TF261221CONC01`,
        paymentId: payment.id,
        orderId,
        reconciliationStatus: 'verified',
        nextPaymentStatus: 'succeeded',
        relayStatus: 'pending',
      });
      expect(storedEvents[0]!.occurredAt?.toISOString()).toBe('2026-12-21T08:30:00.000Z');
      expect(storedEvents[0]!.receivedAt.getTime()).not.toBe(
        storedEvents[0]!.occurredAt?.getTime(),
      );

      // Same event key (`orderCode:reference`) but conflicting signed amount must be flagged.
      const conflictingVerified = adapter.verifyWebhook(
        buildSanitizedPayosWebhook({
          orderCode,
          amount: 250_000,
          reference: 'TF261221CONC01',
          paymentLinkId: 'payos-link-concurrent-1',
        }),
      );
      const conflictRes = await serviceB.handleVerifiedWebhook(conflictingVerified);
      expect(conflictRes.kind).toBe('conflict');

      const afterConflict = await eventsRepoA.findById(storedEvents[0]!.id);
      expect(afterConflict?.conflictCount).toBe(1);
      expect(afterConflict?.lastConflictPayload).toMatchObject({ amount: 250_000 });
      expect((await repoA.findById(payment.id))?.status).toBe('succeeded');
    } finally {
      await secondDb.destroy();
    }
  });

  it('handles out-of-order stale events, late money after succeeded/expired, amount mismatches, and missing payments', async () => {
    const paymentsRepo = new PaymentsRepository(db);
    const eventsRepo = new ProviderEventsRepository(db);
    const eventsService = new ProviderEventsService(paymentsRepo, eventsRepo, TEST_LOGGER);
    const adapter = createPayosTestAdapter();

    // 1. Out-of-order stale failure & late extra transfer after succeeded
    const orderId = randomUUID();
    const orderCode = 2_222_333_444_555;
    const { payment } = await paymentsRepo.createOrFindActive({
      expectedAttempts: 0,
      orderId,
      amount: 120_000,
      provider: 'payos',
      providerOrderCode: String(orderCode),
      expiresAt: new Date(futureIso(15)),
      providerExpiresAt: new Date(futureIso(15)),
    });
    await paymentsRepo.attachProviderLink({
      id: payment.id,
      revision: payment.revision,
      providerRef: 'payos-link-order-1',
      checkoutUrl: 'https://pay.payos.vn/web/payos-link-order-1',
      status: 'pending',
      updatedAt: new Date(),
    });

    await eventsService.handleVerifiedWebhook(
      adapter.verifyWebhook(
        buildSanitizedPayosWebhook({
          orderCode,
          amount: 120_000,
          reference: 'TF-FIRST-SETTLE',
          paymentLinkId: 'payos-link-order-1',
        }),
      ),
    );
    expect((await paymentsRepo.findById(payment.id))?.status).toBe('succeeded');

    // Out-of-order stale expired event must never downgrade succeeded
    const staleRes = await eventsService.ingest({
      provider: 'payos',
      providerEventId: `${orderCode}:STALE-EXPIRED`,
      reference: String(orderCode),
      providerRef: 'payos-link-order-1',
      transactionRef: null,
      amount: 0,
      currency: 'VND',
      state: 'expired',
      occurredAt: pastDate(2),
    });
    expect(staleRes.kind).toBe('processed');
    expect(staleRes.event.reconciliationStatus).toBe('ignored_stale');
    expect(staleRes.event.reconciliationReason).toBe('already_succeeded');
    expect((await paymentsRepo.findById(payment.id))?.status).toBe('succeeded');

    // Late extra money arriving after succeeded leaves durable reconciliation trace
    const lateExtra = await eventsService.handleVerifiedWebhook(
      adapter.verifyWebhook(
        buildSanitizedPayosWebhook({
          orderCode,
          amount: 120_000,
          reference: 'TF-SECOND-LATE',
          paymentLinkId: 'payos-link-order-1',
        }),
      ),
    );
    expect(lateExtra.kind).toBe('processed');
    if (lateExtra.kind === 'processed') {
      expect(lateExtra.event.reconciliationStatus).toBe('needs_reconciliation');
      expect(lateExtra.event.reconciliationReason).toBe('late_payment_after_succeeded');
      expect(lateExtra.event.relayStatus).toBe('not_required');
    }

    // 2. Late money arriving on an expired attempt after a 2nd attempt is already active
    const multiOrderId = randomUUID();
    const firstAttemptCode = 3_111_111_111_111;
    const secondAttemptCode = 3_222_222_222_222;
    const firstAttempt = await paymentsRepo.createOrFindActive({
      expectedAttempts: 0,
      orderId: multiOrderId,
      amount: 90_000,
      provider: 'payos',
      providerOrderCode: String(firstAttemptCode),
      expiresAt: new Date(futureIso(15)),
      providerExpiresAt: new Date(futureIso(15)),
    });
    await paymentsRepo.updateStatus({
      id: firstAttempt.payment.id,
      revision: firstAttempt.payment.revision,
      status: 'expired',
      updatedAt: new Date(),
    });
    await paymentsRepo.createOrFindActive({
      expectedAttempts: 1,
      orderId: multiOrderId,
      amount: 90_000,
      provider: 'payos',
      providerOrderCode: String(secondAttemptCode),
      expiresAt: new Date(futureIso(15)),
      providerExpiresAt: new Date(futureIso(15)),
    });

    const lateOnExpired = await eventsService.handleVerifiedWebhook(
      adapter.verifyWebhook(
        buildSanitizedPayosWebhook({
          orderCode: firstAttemptCode,
          amount: 90_000,
          reference: 'TF-LATE-EXPIRED',
          paymentLinkId: 'payos-link-expired-attempt',
        }),
      ),
    );
    expect(lateOnExpired.kind).toBe('processed');
    if (lateOnExpired.kind === 'processed') {
      expect(lateOnExpired.event.reconciliationStatus).toBe('verified');
      expect(lateOnExpired.event.reconciliationReason).toBe('late_payment_after_terminal');
      expect(lateOnExpired.event.nextPaymentStatus).toBe('succeeded');
      expect(lateOnExpired.event.relayStatus).toBe('pending');
    }
    expect((await paymentsRepo.findById(firstAttempt.payment.id))?.status).toBe('expired');
    expect(await paymentsRepo.hasUnresolvedReceipt(multiOrderId)).toBe(true);

    // 3. Partial payment, overpayment, and unmatched payment
    const mismatchOrderCode = 4_444_555_666_777;
    const mismatchAttempt = await paymentsRepo.createOrFindActive({
      expectedAttempts: 0,
      orderId: randomUUID(),
      amount: 200_000,
      provider: 'payos',
      providerOrderCode: String(mismatchOrderCode),
      expiresAt: new Date(futureIso(15)),
      providerExpiresAt: new Date(futureIso(15)),
    });

    const partial = await eventsService.handleVerifiedWebhook(
      adapter.verifyWebhook(
        buildSanitizedPayosWebhook({
          orderCode: mismatchOrderCode,
          amount: 100_000,
          reference: 'TF-PARTIAL-PG',
          paymentLinkId: 'payos-link-mismatch',
        }),
      ),
    );
    expect(partial.kind === 'processed' && partial.event.reconciliationStatus).toBe(
      'partial_payment',
    );

    const overpaid = await eventsService.handleVerifiedWebhook(
      adapter.verifyWebhook(
        buildSanitizedPayosWebhook({
          orderCode: mismatchOrderCode,
          amount: 250_000,
          reference: 'TF-OVER-PG',
          paymentLinkId: 'payos-link-mismatch',
        }),
      ),
    );
    expect(overpaid.kind === 'processed' && overpaid.event.reconciliationReason).toBe(
      'amount_mismatch',
    );
    expect((await paymentsRepo.findById(mismatchAttempt.payment.id))?.status).toBe('pending');

    const unmatched = await eventsService.handleVerifiedWebhook(
      adapter.verifyWebhook(
        buildSanitizedPayosWebhook({
          orderCode: 9_999_888_777_666,
          amount: 120_000,
          reference: 'TF-UNMATCHED-PG',
          paymentLinkId: 'payos-link-unmatched',
        }),
      ),
    );
    expect(unmatched.kind === 'processed' && unmatched.event.reconciliationReason).toBe(
      'payment_not_found',
    );

    const openCases = await db('reconciliations')
      .whereIn('reason', [
        'late_payment_after_succeeded',
        'late_payment_after_terminal',
        'partial_amount',
        'amount_mismatch',
        'payment_not_found',
      ])
      .select('event_id', 'reason', 'expected_amount', 'received_amount');
    expect(openCases.map((c) => c.reason).sort()).toEqual([
      'amount_mismatch',
      'late_payment_after_succeeded',
      'partial_amount',
      'payment_not_found',
    ]);
  });

  it('refuses to issue a new checkout link once a closed or expired link has received a late payment', async () => {
    const paymentsRepo = new PaymentsRepository(db);
    const eventsRepo = new ProviderEventsRepository(db);
    const eventsService = new ProviderEventsService(paymentsRepo, eventsRepo, TEST_LOGGER);
    const gateway = new FakeGateway();
    const createSpy = vi.spyOn(gateway, 'createLink');
    const paymentsService = new PaymentsService(paymentsRepo, gateway, TEST_LOGGER);

    const orderId = randomUUID();
    const expiresAt = futureIso(15);
    const first = await paymentsService.createCheckout({ orderId, amount: 180_000, expiresAt });
    const saved = (await paymentsRepo.findById(first.paymentId))!;
    await paymentsRepo.updateStatus({
      id: saved.id,
      revision: saved.revision,
      status: 'expired',
      updatedAt: new Date(),
    });

    // Late full-amount payment arrives on the closed link and is queued for Core
    const late = await eventsService.ingest({
      provider: 'mock',
      providerEventId: `mock:${saved.id}:late`,
      reference: saved.providerOrderCode,
      providerRef: saved.providerRef,
      transactionRef: 'FT-CLOSED-LATE',
      amount: 180_000,
      currency: 'VND',
      state: 'paid',
      occurredAt: new Date(Date.now() + 20 * 60_000),
    });
    expect(late.event).toMatchObject({
      reconciliationStatus: 'verified',
      reconciliationReason: 'paid_after_expiry',
      nextPaymentStatus: 'succeeded',
      relayStatus: 'pending',
    });
    expect((await paymentsRepo.findById(saved.id))?.status).toBe('expired');

    // Even after relay completes (e.g. refund_pending), a new link must never be issued
    await eventsService.markRelayed(late.event.id, 'refund_pending');
    expect(await paymentsRepo.hasUnresolvedReceipt(orderId)).toBe(true);

    await expect(
      paymentsService.createCheckout({ orderId, amount: 180_000, expiresAt }),
    ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(await paymentsRepo.countByOrderId(orderId)).toBe(1);
  });

  it('reconciles webhook after createCheckout timeout, rolls back mid-transaction failures cleanly, and preserves pending relay across restart', async () => {
    const paymentsRepo = new PaymentsRepository(db);
    const eventsRepo = new ProviderEventsRepository(db);
    const adapter = createPayosTestAdapter();

    let reservedCode = '';
    const flakyPayosGateway: PaymentGateway = {
      provider: 'payos',
      prepareAttempt: (input) => {
        const prepared = adapter.prepareAttempt(input);
        reservedCode = prepared.reference;
        return prepared;
      },
      async createLink() {
        throw new GatewayError('timeout', 'PayOS timed out after creating link');
      },
      async findLink(reference) {
        return {
          reference,
          providerRef: 'payos-link-timeout-pg',
          amount: 140_000,
          amountPaid: 140_000,
          amountRemaining: 0,
          state: 'paid',
          checkoutUrl: 'https://pay.payos.vn/web/payos-link-timeout-pg',
        };
      },
      cancelLink: async () => null,
    };

    const paymentsService = new PaymentsService(paymentsRepo, flakyPayosGateway, TEST_LOGGER);
    const eventsService = new ProviderEventsService(paymentsRepo, eventsRepo, TEST_LOGGER);
    const orderId = randomUUID();
    const expiresAt = futureIso(15);

    await expect(
      paymentsService.createCheckout({ orderId, amount: 140_000, expiresAt }),
    ).rejects.toMatchObject({ code: 'GATEWAY_TIMEOUT' });

    const pendingRow = await paymentsRepo.findActiveByOrderId(orderId);
    expect(pendingRow?.status).toBe('pending');
    expect(pendingRow?.providerRef).toBeNull();

    const verifiedWebhook = adapter.verifyWebhook(
      buildSanitizedPayosWebhook({
        orderCode: Number(reservedCode),
        amount: 140_000,
        reference: 'TF-AFTER-TIMEOUT-01',
        paymentLinkId: 'payos-link-timeout-pg',
      }),
    );

    // Simulate failure between payment UPDATE and event reconciliation UPDATE inside transaction
    const updateSpy = vi
      .spyOn(ProviderEventsRepository.prototype, 'updateReconciliation')
      .mockRejectedValueOnce(new Error('Simulated failure between DB writes'));

    try {
      await expect(eventsService.handleVerifiedWebhook(verifiedWebhook)).rejects.toThrow(
        'Simulated failure between DB writes',
      );
    } finally {
      updateSpy.mockRestore();
    }

    // Both tables must have rolled back atomically so retry remains fully functional
    const afterRollback = await paymentsRepo.findById(pendingRow!.id);
    expect(afterRollback?.status).toBe('pending');
    expect(afterRollback?.providerRef).toBeNull();
    expect(
      await eventsRepo.findByProviderKey('payos', `${reservedCode}:TF-AFTER-TIMEOUT-01`),
    ).toBeNull();

    // Retry of the exact same webhook succeeds and persists relay state
    const settledRes = await eventsService.handleVerifiedWebhook(verifiedWebhook);
    expect(settledRes.kind).toBe('processed');
    const afterCommit = await paymentsRepo.findById(pendingRow!.id);
    expect(afterCommit?.status).toBe('succeeded');
    expect(afterCommit?.providerRef).toBe('payos-link-timeout-pg');

    // Subsequent createCheckout retry recovers checkoutUrl cleanly
    const recoveredCheckout = await paymentsService.createCheckout({
      orderId,
      amount: 140_000,
      expiresAt,
    });
    expect(recoveredCheckout).toEqual({
      qr: null,
      paymentId: pendingRow!.id,
      status: 'succeeded',
      checkoutUrl: 'https://pay.payos.vn/web/payos-link-timeout-pg',
    });

    // Fresh service instance (simulating restart) picks up pending relay event idempotently
    const restartedEventsService = new ProviderEventsService(
      new PaymentsRepository(db),
      new ProviderEventsRepository(db),
      TEST_LOGGER,
    );
    const pendingRelays = await restartedEventsService.listPendingRelay();
    expect(pendingRelays.some((item) => item.paymentId === pendingRow!.id)).toBe(true);
    const targetRelay = pendingRelays.find((item) => item.paymentId === pendingRow!.id)!;
    const marked = await restartedEventsService.markRelayed(targetRelay.id);
    expect(marked).toMatchObject({ relayStatus: 'relayed', relayOutcome: 'applied' });
    expect(await restartedEventsService.markRelayed(targetRelay.id)).toBeNull();
  });

  it('preserves succeeded state when webhook commits while cancelLink is in flight on PostgreSQL', async () => {
    const paymentsRepo = new PaymentsRepository(db);
    const eventsRepo = new ProviderEventsRepository(db);
    const eventsService = new ProviderEventsService(paymentsRepo, eventsRepo, TEST_LOGGER);
    const orderId = randomUUID();
    const expiresAt = futureIso(15);
    const entered = createDeferred();
    const release = createDeferred();

    const adapter = new PayosAdapter({
      clientId: 'test-client-id',
      apiKey: 'test-api-key',
      checksumKey: TEST_PAYOS_CHECKSUM_KEY,
      baseUrl: 'https://api-merchant.payos.vn',
      checkoutBaseUrl: 'https://pay.payos.vn/web',
      timeoutMs: 5000,
      returnUrl: 'https://cinema.local/return',
      cancelUrl: 'https://cinema.local/cancel',
    });

    const gateway: PaymentGateway = {
      provider: 'payos',
      prepareAttempt: (input) => adapter.prepareAttempt(input),
      createLink: async (input) => ({
        providerRef: 'payos-link-race-cancel',
        reference: input.reference,
        amount: input.amount,
        state: 'pending',
        checkoutUrl: 'https://pay.payos.vn/web/payos-link-race-cancel',
      }),
      findLink: async () => null,
      cancelLink: async (reference) => {
        entered.resolve();
        await release.promise;
        return {
          providerRef: 'payos-link-race-cancel',
          reference,
          amount: 160_000,
          state: 'expired',
          amountPaid: 0,
          amountRemaining: 160_000,
          checkoutUrl: 'https://pay.payos.vn/web/payos-link-race-cancel',
        };
      },
    };

    const service = new PaymentsService(paymentsRepo, gateway, TEST_LOGGER);
    const created = await service.createCheckout({ orderId, amount: 160_000, expiresAt });
    const row = await paymentsRepo.findById(created.paymentId);

    const cancelling = service.cancelOrderPayment(orderId);
    await entered.promise;

    const verified = adapter.verifyWebhook(
      buildSanitizedPayosWebhook({
        orderCode: Number(row!.providerOrderCode),
        amount: 160_000,
        reference: 'TF-RACE-CANCEL-01',
        paymentLinkId: 'payos-link-race-cancel',
      }),
    );
    await eventsService.handleVerifiedWebhook(verified);
    release.resolve();

    expect(await cancelling).toEqual({ outcome: 'paid' });
    expect((await paymentsRepo.findById(created.paymentId))?.status).toBe('succeeded');
  });

  it('forwards the full payment to Core when money arrives after cancelOrderPayment expires the attempt', async () => {
    const paymentsRepo = new PaymentsRepository(db);
    const eventsRepo = new ProviderEventsRepository(db);
    const eventsService = new ProviderEventsService(paymentsRepo, eventsRepo, TEST_LOGGER);
    const orderId = randomUUID();
    const expiresAt = futureIso(15);

    const adapter = new PayosAdapter({
      clientId: 'test-client-id',
      apiKey: 'test-api-key',
      checksumKey: TEST_PAYOS_CHECKSUM_KEY,
      baseUrl: 'https://api-merchant.payos.vn',
      checkoutBaseUrl: 'https://pay.payos.vn/web',
      timeoutMs: 5000,
      returnUrl: 'https://cinema.local/return',
      cancelUrl: 'https://cinema.local/cancel',
    });

    const gateway: PaymentGateway = {
      provider: 'payos',
      prepareAttempt: (input) => adapter.prepareAttempt(input),
      createLink: async (input) => ({
        providerRef: 'payos-link-late-after-cancel',
        reference: input.reference,
        amount: input.amount,
        state: 'pending',
        checkoutUrl: 'https://pay.payos.vn/web/payos-link-late-after-cancel',
      }),
      findLink: async () => null,
      cancelLink: async (reference) => ({
        providerRef: 'payos-link-late-after-cancel',
        reference,
        amount: 180_000,
        state: 'expired',
        amountPaid: 0,
        amountRemaining: 180_000,
        checkoutUrl: 'https://pay.payos.vn/web/payos-link-late-after-cancel',
      }),
    };

    const service = new PaymentsService(paymentsRepo, gateway, TEST_LOGGER);
    const created = await service.createCheckout({ orderId, amount: 180_000, expiresAt });
    const row = await paymentsRepo.findById(created.paymentId);

    expect(await service.cancelOrderPayment(orderId)).toEqual({ outcome: 'cancelled' });
    expect((await paymentsRepo.findById(created.paymentId))?.status).toBe('expired');

    const lateWebhook = adapter.verifyWebhook(
      buildSanitizedPayosWebhook({
        orderCode: Number(row!.providerOrderCode),
        amount: 180_000,
        reference: 'TF-LATE-AFTER-CANCEL-01',
        paymentLinkId: 'payos-link-late-after-cancel',
      }),
    );
    const handled = await eventsService.handleVerifiedWebhook(lateWebhook);
    expect(handled).toMatchObject({
      kind: 'processed',
      event: {
        reconciliationStatus: 'verified',
        reconciliationReason: 'late_payment_after_terminal',
        nextPaymentStatus: 'succeeded',
        relayStatus: 'pending',
      },
    });
    expect((await paymentsRepo.findById(created.paymentId))?.status).toBe('expired');
  });
});
