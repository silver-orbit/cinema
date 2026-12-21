import { FakeGateway, preparation, referenceFor } from '../fakes/gateway';
import { PaymentsRepository } from '@/model/payments.repository';
import { GatewayError, type PaymentGateway } from '@/services/payments.ports';
import { PaymentsService } from '@/services/payments.service';
import { randomUUID } from 'node:crypto';
import { createLogger } from '@repo/backend';
import { createDb } from '@repo/backend/database';
import { describe, expect, it, vi } from 'vitest';
import * as initMigration from '@/db/migrations/20261129000000_create_payments';
import * as payosColumnsMigration from '@/db/migrations/20261217000000_add_payos_checkout_columns';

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
        expires_at: new Date(futureIso()),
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
        expires_at: new Date(futureIso()),
      });

      await expect(payosColumnsMigration.up(legacyDb)).rejects.toThrow(
        /payments_status_check.*legacy_invalid/,
      );
    } finally {
      await legacyDb.raw('DROP SCHEMA IF EXISTS ?? CASCADE', [legacySchema]);
      await legacyDb.destroy();
    }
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
      orderId,
      amount: 150_000,
      provider: 'mock',
      providerOrderCode: referenceFor(orderId, 0),
      expiresAt: new Date(futureIso(15)),
      now: new Date(),
    });

    const attached = await repository.attachProviderLink({
      id: payment.id,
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
      providerRef: 'remote_ref_qr',
      checkoutUrl: 'https://example.org/lookup_url',
      status: 'pending',
      updatedAt: new Date(),
    });
    expect(reattached?.checkoutUrl).toBe('https://example.org/lookup_url');
    expect(reattached?.qr).toEqual(qr);
  });

  it('prevents a late attachProviderLink(pending) from overwriting a concurrent succeeded update', async () => {
    const repository = new PaymentsRepository(db);
    const orderId = randomUUID();
    const reference = referenceFor(orderId, 0);
    const now = new Date();
    const expiresAtDate = new Date(futureIso(15));

    const { payment } = await repository.createOrFindActive({
      orderId,
      amount: 150_000,
      provider: 'mock',
      providerOrderCode: reference,
      expiresAt: expiresAtDate,
      now,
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
      orderId,
      amount: 180_000,
      provider: 'mock',
      providerOrderCode: reference,
      expiresAt: expiredAt,
      now: createdAt,
    });
    await repository.attachProviderLink({
      id: payment.id,
      providerRef: 'remote_ref_1',
      checkoutUrl: 'https://example.org/remote_ref_1',
      status: 'pending',
      updatedAt: createdAt,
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

    const resultB = await serviceB.createCheckout(retryInput);
    expect(resultB).toEqual({
      paymentId: payment.id,
      status: 'succeeded',
      checkoutUrl: 'https://example.org/remote_ref_1',
      qr: null,
    });

    releaseLookupA.resolve();
    const resultA = await promiseA;

    expect(resultA).toEqual({
      paymentId: payment.id,
      status: 'succeeded',
      checkoutUrl: 'https://example.org/remote_ref_1',
      qr: null,
    });
    expect(createSpyA).not.toHaveBeenCalled();
    expect(await repository.countByOrderId(orderId)).toBe(1);

    const persisted = await repository.findById(payment.id);
    expect(persisted?.status).toBe('succeeded');
  });
});
