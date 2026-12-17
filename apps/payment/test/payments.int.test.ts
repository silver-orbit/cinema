import { randomUUID } from 'node:crypto';
import { createLogger } from '@repo/backend';
import { createDb } from '@repo/backend/database';
import { describe, expect, it, vi } from 'vitest';
import { loadEnv, SERVICE_NAME } from '@/config';
import * as initMigration from '@/db/migrations/20261129000000_create_payments';
import * as payosColumnsMigration from '@/db/migrations/20261217000000_add_payos_checkout_columns';
import { PaymentsRepository, PaymentsService } from '@/modules/payments';
import {
  derivePayosOrderCode,
  FakePayosAdapter,
  PayosGatewayError,
  type PayosGateway,
} from '@/payos';
import { TEST_API_SERVICE_PUBLIC_KEY } from './helpers';
import { useTestDb } from './support/database';

const { db, url } = useTestDb();

const TEST_LOGGER = createLogger(
  loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://payment:payment@localhost:5432/cinema_test',
    API_SERVICE_PUBLIC_KEY: TEST_API_SERVICE_PUBLIC_KEY,
    PAYOS_ADAPTER: 'fake',
    PAYOS_RETURN_URL: 'https://cinema.local/return',
    PAYOS_CANCEL_URL: 'https://cinema.local/cancel',
  }),
  SERVICE_NAME,
);

const CHECKOUT_CONFIG = {
  returnUrl: 'https://cinema.local/return',
  cancelUrl: 'https://cinema.local/cancel',
};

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
        provider: 'payos',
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
        provider: 'payos',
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
    const gateway = new FakePayosAdapter();
    const service = new PaymentsService(repository, gateway, CHECKOUT_CONFIG, TEST_LOGGER);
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
    const backingFake = new FakePayosAdapter();
    const flakyGateway: PayosGateway = {
      async createPaymentLink(input) {
        const created = await backingFake.createPaymentLink(input);
        if (shouldTimeout) {
          throw new PayosGatewayError('timeout', 'Simulated timeout after provider creation');
        }
        return created;
      },
      getPaymentLink: (code) => backingFake.getPaymentLink(code),
    };
    const flakyService = new PaymentsService(
      repository,
      flakyGateway,
      CHECKOUT_CONFIG,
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
    expect(persisted?.providerRef).toBe(`fake_${derivePayosOrderCode(timeoutOrderId, 0)}`);
  });

  it('prevents a late attachProviderLink(pending) from overwriting a concurrent succeeded update', async () => {
    const repository = new PaymentsRepository(db);
    const orderId = randomUUID();
    const orderCode = derivePayosOrderCode(orderId, 0);
    const now = new Date();
    const expiresAtDate = new Date(futureIso(15));

    const { payment } = await repository.createOrFindActive({
      orderId,
      amount: 150_000,
      provider: 'payos',
      providerOrderCode: orderCode,
      expiresAt: expiresAtDate,
      now,
    });

    const enteredLookupA = createDeferred();
    const releaseLookupA = createDeferred();

    const gatewayA: PayosGateway = {
      createPaymentLink: vi.fn(),
      async getPaymentLink(code) {
        enteredLookupA.resolve();
        await releaseLookupA.promise;
        return {
          paymentLinkId: 'payos_same_ref',
          orderCode: code,
          amount: 150_000,
          amountPaid: 0,
          amountRemaining: 150_000,
          state: 'pending',
          rawStatus: 'PENDING',
          checkoutUrl: 'https://pay.payos.vn/web/stale_pending_url',
        };
      },
    };

    const gatewayB: PayosGateway = {
      createPaymentLink: vi.fn(),
      async getPaymentLink(code) {
        return {
          paymentLinkId: 'payos_same_ref',
          orderCode: code,
          amount: 150_000,
          amountPaid: 150_000,
          amountRemaining: 0,
          state: 'paid',
          rawStatus: 'PAID',
          checkoutUrl: 'https://pay.payos.vn/web/final_paid_url',
        };
      },
    };

    const serviceA = new PaymentsService(repository, gatewayA, CHECKOUT_CONFIG, TEST_LOGGER);
    const serviceB = new PaymentsService(repository, gatewayB, CHECKOUT_CONFIG, TEST_LOGGER);
    const input = { orderId, amount: 150_000, expiresAt: expiresAtDate.toISOString() };

    const promiseA = serviceA.createCheckout(input);
    await enteredLookupA.promise;

    // Request B settles `succeeded` while Request A is suspended in HTTP lookup (no row lock held).
    const resultB = await serviceB.createCheckout(input);
    expect(resultB).toEqual({
      paymentId: payment.id,
      status: 'succeeded',
      checkoutUrl: 'https://pay.payos.vn/web/final_paid_url',
    });

    releaseLookupA.resolve();
    const resultA = await promiseA;

    expect(resultA).toEqual({
      paymentId: payment.id,
      status: 'succeeded',
      checkoutUrl: 'https://pay.payos.vn/web/final_paid_url',
    });

    const persisted = await repository.findById(payment.id);
    expect(persisted?.status).toBe('succeeded');
    expect(persisted?.checkoutUrl).toBe('https://pay.payos.vn/web/final_paid_url');
    expect(await repository.countByOrderId(orderId)).toBe(1);
  });

  it('prevents a late updateStatus(expired) from overwriting succeeded or spawning a new attempt', async () => {
    const repository = new PaymentsRepository(db);
    const orderId = randomUUID();
    const orderCode = derivePayosOrderCode(orderId, 0);
    const createdAt = pastDate(20);
    const expiredAt = pastDate(5);

    const { payment } = await repository.createOrFindActive({
      orderId,
      amount: 180_000,
      provider: 'payos',
      providerOrderCode: orderCode,
      expiresAt: expiredAt,
      now: createdAt,
    });
    await repository.attachProviderLink({
      id: payment.id,
      providerRef: 'payos_ref_1',
      checkoutUrl: 'https://pay.payos.vn/web/payos_ref_1',
      status: 'pending',
      updatedAt: createdAt,
    });

    const enteredLookupA = createDeferred();
    const releaseLookupA = createDeferred();
    const createSpyA = vi.fn<PayosGateway['createPaymentLink']>();

    const gatewayA: PayosGateway = {
      createPaymentLink: createSpyA,
      async getPaymentLink(code) {
        enteredLookupA.resolve();
        await releaseLookupA.promise;
        return {
          paymentLinkId: 'payos_ref_1',
          orderCode: code,
          amount: 180_000,
          amountPaid: 0,
          amountRemaining: 180_000,
          state: 'expired',
          rawStatus: 'EXPIRED',
          checkoutUrl: 'https://pay.payos.vn/web/payos_ref_1',
        };
      },
    };

    const gatewayB: PayosGateway = {
      createPaymentLink: vi.fn(),
      async getPaymentLink(code) {
        return {
          paymentLinkId: 'payos_ref_1',
          orderCode: code,
          amount: 180_000,
          amountPaid: 180_000,
          amountRemaining: 0,
          state: 'paid',
          rawStatus: 'PAID',
          checkoutUrl: 'https://pay.payos.vn/web/payos_ref_1',
        };
      },
    };

    const serviceA = new PaymentsService(repository, gatewayA, CHECKOUT_CONFIG, TEST_LOGGER);
    const serviceB = new PaymentsService(repository, gatewayB, CHECKOUT_CONFIG, TEST_LOGGER);
    const retryInput = { orderId, amount: 180_000, expiresAt: futureIso(15) };

    const promiseA = serviceA.createCheckout(retryInput);
    await enteredLookupA.promise;

    const resultB = await serviceB.createCheckout(retryInput);
    expect(resultB).toEqual({
      paymentId: payment.id,
      status: 'succeeded',
      checkoutUrl: 'https://pay.payos.vn/web/payos_ref_1',
    });

    releaseLookupA.resolve();
    const resultA = await promiseA;

    expect(resultA).toEqual({
      paymentId: payment.id,
      status: 'succeeded',
      checkoutUrl: 'https://pay.payos.vn/web/payos_ref_1',
    });
    expect(createSpyA).not.toHaveBeenCalled();
    expect(await repository.countByOrderId(orderId)).toBe(1);

    const persisted = await repository.findById(payment.id);
    expect(persisted?.status).toBe('succeeded');
  });
});
