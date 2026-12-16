import { randomUUID } from 'node:crypto';
import { createLogger, GatewayTimeoutException, ServiceUnavailableException } from '@repo/backend';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEnv, SERVICE_NAME } from '@/config';
import {
  PaymentAmountMismatchException,
  PaymentOrderExpiredException,
  PaymentsService,
} from '@/modules/payments';
import {
  FakePayosAdapter,
  PayosGatewayError,
  type CreatePayosLinkInput,
  type PayosGateway,
  type PayosPaymentLink,
} from '@/payos';
import { createFakePaymentsRepository } from './fakes/payments.repository';
import { TEST_API_SERVICE_PUBLIC_KEY } from './helpers';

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

describe('PaymentsService', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-17T03:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates a PayOS checkout link, persists orderId -> providerOrderCode/paymentLinkId, and stays idempotent', async () => {
    const repository = createFakePaymentsRepository();
    const gateway = new FakePayosAdapter();
    const service = new PaymentsService(repository, gateway, CHECKOUT_CONFIG, TEST_LOGGER);
    const orderId = randomUUID();
    const expiresAt = '2026-12-17T03:15:00.000Z';

    const first = await service.createCheckout({ orderId, amount: 150_000, expiresAt });
    const second = await service.createCheckout({ orderId, amount: 150_000, expiresAt });

    expect(first).toEqual(second);
    expect(first.status).toBe('pending');
    expect(first.checkoutUrl).toMatch(/^https:\/\/pay\.payos\.vn\/web\/fake_/);
    expect(repository.payments).toHaveLength(1);
    expect(repository.payments[0]).toMatchObject({
      id: first.paymentId,
      orderId,
      amount: 150_000,
      provider: 'payos',
      providerRef: `fake_${repository.payments[0]?.providerOrderCode}`,
      checkoutUrl: first.checkoutUrl,
      status: 'pending',
    });
  });

  it('rejects duplicate orderId when requested amount differs', async () => {
    const repository = createFakePaymentsRepository();
    const gateway = new FakePayosAdapter();
    const service = new PaymentsService(repository, gateway, CHECKOUT_CONFIG, TEST_LOGGER);
    const orderId = randomUUID();
    const expiresAt = '2026-12-17T03:15:00.000Z';

    await service.createCheckout({ orderId, amount: 150_000, expiresAt });

    await expect(
      service.createCheckout({ orderId, amount: 180_000, expiresAt }),
    ).rejects.toBeInstanceOf(PaymentAmountMismatchException);
  });

  it('rejects expired orders before calling PayOS', async () => {
    const repository = createFakePaymentsRepository();
    const createSpy = vi.fn<PayosGateway['createPaymentLink']>();
    const gateway: PayosGateway = {
      createPaymentLink: createSpy,
      getPaymentLink: vi.fn(),
    };
    const service = new PaymentsService(repository, gateway, CHECKOUT_CONFIG, TEST_LOGGER);

    await expect(
      service.createCheckout({
        orderId: randomUUID(),
        amount: 150_000,
        expiresAt: '2026-12-17T02:59:59.000Z',
      }),
    ).rejects.toBeInstanceOf(PaymentOrderExpiredException);
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('reconciles with the same providerOrderCode after a timeout and reuses an already-created link', async () => {
    const repository = createFakePaymentsRepository();
    let createdInput: CreatePayosLinkInput | undefined;
    let remoteLink: PayosPaymentLink | null = null;
    let shouldTimeout = true;

    const createSpy = vi.fn<PayosGateway['createPaymentLink']>(async (input) => {
      createdInput = input;
      if (shouldTimeout) {
        // Simulate PayOS having created the link before the client timed out.
        remoteLink = {
          paymentLinkId: `payos_${input.orderCode}`,
          orderCode: input.orderCode,
          amount: input.amount,
          status: 'PENDING',
          checkoutUrl: `https://pay.payos.vn/web/payos_${input.orderCode}`,
        };
        throw new PayosGatewayError('timeout', 'PayOS request timed out');
      }
      throw new Error('createPaymentLink should not be called when link already exists');
    });
    const getSpy = vi.fn<PayosGateway['getPaymentLink']>(async (orderCode) => {
      expect(orderCode).toBe(createdInput?.orderCode);
      return remoteLink;
    });

    const service = new PaymentsService(
      repository,
      { createPaymentLink: createSpy, getPaymentLink: getSpy },
      CHECKOUT_CONFIG,
      TEST_LOGGER,
    );

    const orderId = randomUUID();
    const expiresAt = '2026-12-17T03:15:00.000Z';

    await expect(
      service.createCheckout({ orderId, amount: 220_000, expiresAt }),
    ).rejects.toBeInstanceOf(GatewayTimeoutException);

    expect(repository.payments).toHaveLength(1);
    expect(repository.payments[0]?.providerRef).toBeNull();
    const stableCode = repository.payments[0]?.providerOrderCode;

    shouldTimeout = false;
    const recovered = await service.createCheckout({ orderId, amount: 220_000, expiresAt });

    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(getSpy).toHaveBeenCalledExactlyOnceWith(stableCode);
    expect(recovered).toEqual({
      paymentId: repository.payments[0]?.id,
      status: 'pending',
      checkoutUrl: `https://pay.payos.vn/web/payos_${stableCode}`,
    });
  });

  it('retries creation with the same providerOrderCode when reconciliation confirms PayOS has no record', async () => {
    const repository = createFakePaymentsRepository();
    let failFirstCreate = true;

    const createSpy = vi.fn<PayosGateway['createPaymentLink']>(async (input) => {
      if (failFirstCreate) {
        failFirstCreate = false;
        throw new PayosGatewayError('timeout', 'PayOS request timed out');
      }
      return {
        paymentLinkId: `payos_retry_${input.orderCode}`,
        orderCode: input.orderCode,
        amount: input.amount,
        status: 'PENDING',
        checkoutUrl: `https://pay.payos.vn/web/payos_retry_${input.orderCode}`,
      };
    });
    const getSpy = vi.fn<PayosGateway['getPaymentLink']>(async () => null);

    const service = new PaymentsService(
      repository,
      { createPaymentLink: createSpy, getPaymentLink: getSpy },
      CHECKOUT_CONFIG,
      TEST_LOGGER,
    );

    const orderId = randomUUID();
    const expiresAt = '2026-12-17T03:15:00.000Z';

    await expect(
      service.createCheckout({ orderId, amount: 120_000, expiresAt }),
    ).rejects.toBeInstanceOf(GatewayTimeoutException);

    const result = await service.createCheckout({ orderId, amount: 120_000, expiresAt });

    expect(createSpy).toHaveBeenCalledTimes(2);
    expect(createSpy.mock.calls[0]?.[0].orderCode).toBe(createSpy.mock.calls[1]?.[0].orderCode);
    expect(getSpy).toHaveBeenCalledExactlyOnceWith(createSpy.mock.calls[0]?.[0].orderCode);
    expect(result.checkoutUrl).toContain('payos_retry_');
  });

  it('maps PayOS config errors to ServiceUnavailableException', async () => {
    const repository = createFakePaymentsRepository();
    const gateway: PayosGateway = {
      createPaymentLink: vi.fn(async () => {
        throw new PayosGatewayError('config', 'Invalid credentials', { httpStatus: 401 });
      }),
      getPaymentLink: vi.fn(),
    };
    const service = new PaymentsService(repository, gateway, CHECKOUT_CONFIG, TEST_LOGGER);

    await expect(
      service.createCheckout({
        orderId: randomUUID(),
        amount: 100_000,
        expiresAt: '2026-12-17T03:15:00.000Z',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
