import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  createLogger,
  GatewayTimeoutException,
  ServiceUnavailableException,
} from '@repo/backend';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEnv, SERVICE_NAME } from '@/config';
import {
  PaymentAmountMismatchException,
  PaymentOrderExpiredException,
  PaymentsService,
} from '@/modules/payments';
import {
  derivePayosOrderCode,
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
        remoteLink = {
          paymentLinkId: `payos_${input.orderCode}`,
          orderCode: input.orderCode,
          amount: input.amount,
          state: 'pending',
          rawStatus: 'PENDING',
          amountPaid: 0,
          amountRemaining: input.amount,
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

  it('distinguishes unknown provider status from confirmed PENDING on retry without providerRef', async () => {
    const orderId = randomUUID();
    const orderCode = derivePayosOrderCode(orderId, 0);
    const repository = createFakePaymentsRepository([
      {
        id: randomUUID(),
        orderId,
        amount: 150_000,
        provider: 'payos',
        providerOrderCode: orderCode,
        providerRef: null,
        checkoutUrl: null,
        status: 'pending',
        expiresAt: new Date('2026-12-17T03:15:00.000Z'),
        createdAt: new Date('2026-12-17T02:58:00.000Z'),
        updatedAt: new Date('2026-12-17T02:58:00.000Z'),
      },
    ]);
    const createSpy = vi.fn<PayosGateway['createPaymentLink']>();
    const gateway: PayosGateway = {
      createPaymentLink: createSpy,
      getPaymentLink: vi.fn<PayosGateway['getPaymentLink']>(async () => ({
        paymentLinkId: 'payos_weird_1',
        orderCode,
        amount: 150_000,
        state: 'unknown',
        rawStatus: 'WAITING_BANK',
        checkoutUrl: 'https://pay.payos.vn/web/payos_weird_1',
      })),
    };
    const service = new PaymentsService(repository, gateway, CHECKOUT_CONFIG, TEST_LOGGER);

    await expect(
      service.createCheckout({
        orderId,
        amount: 150_000,
        expiresAt: '2026-12-17T03:15:00.000Z',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(createSpy).not.toHaveBeenCalled();
    expect(repository.payments).toHaveLength(1);
    expect(repository.payments[0]?.status).toBe('pending');
    expect(repository.payments[0]?.providerRef).toBe('payos_weird_1');
  });

  it('keeps status pending and refuses a second link when local expiresAt passed but PayOS GET still returns PENDING', async () => {
    const repository = createFakePaymentsRepository();
    const createSpy = vi.fn<PayosGateway['createPaymentLink']>(async (input) => ({
      paymentLinkId: `payos_${input.orderCode}`,
      orderCode: input.orderCode,
      amount: input.amount,
      state: 'pending',
      rawStatus: 'PENDING',
      checkoutUrl: `https://pay.payos.vn/web/payos_${input.orderCode}`,
    }));
    const getSpy = vi.fn<PayosGateway['getPaymentLink']>(async (orderCode) => ({
      paymentLinkId: `payos_${orderCode}`,
      orderCode,
      amount: 150_000,
      amountPaid: 0,
      amountRemaining: 150_000,
      state: 'pending',
      rawStatus: 'PENDING',
      checkoutUrl: `https://pay.payos.vn/web/payos_${orderCode}`,
    }));
    const service = new PaymentsService(
      repository,
      { createPaymentLink: createSpy, getPaymentLink: getSpy },
      CHECKOUT_CONFIG,
      TEST_LOGGER,
    );

    const orderId = randomUUID();
    await service.createCheckout({
      orderId,
      amount: 150_000,
      expiresAt: '2026-12-17T03:05:00.000Z',
    });

    // Advance past local expiration while PayOS still reports PENDING.
    vi.setSystemTime(new Date('2026-12-17T03:10:00.000Z'));

    await expect(
      service.createCheckout({
        orderId,
        amount: 150_000,
        expiresAt: '2026-12-17T03:25:00.000Z',
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(repository.payments).toHaveLength(1);
    expect(repository.payments[0]?.status).toBe('pending');
  });

  it('keeps status pending and refuses a second link when local expiresAt passed and PayOS GET returns unknown status', async () => {
    const orderId = randomUUID();
    const orderCode = derivePayosOrderCode(orderId, 0);
    const repository = createFakePaymentsRepository([
      {
        id: randomUUID(),
        orderId,
        amount: 150_000,
        provider: 'payos',
        providerOrderCode: orderCode,
        providerRef: 'payos_saved_ref',
        checkoutUrl: 'https://pay.payos.vn/web/payos_saved_ref',
        status: 'pending',
        expiresAt: new Date('2026-12-17T02:55:00.000Z'),
        createdAt: new Date('2026-12-17T02:40:00.000Z'),
        updatedAt: new Date('2026-12-17T02:40:00.000Z'),
      },
    ]);
    const createSpy = vi.fn<PayosGateway['createPaymentLink']>();
    const gateway: PayosGateway = {
      createPaymentLink: createSpy,
      getPaymentLink: vi.fn<PayosGateway['getPaymentLink']>(async () => ({
        paymentLinkId: 'payos_saved_ref',
        orderCode,
        amount: 150_000,
        state: 'unknown',
        rawStatus: 'CHANNEL_CUSTOM_HOLD',
        checkoutUrl: 'https://pay.payos.vn/web/payos_saved_ref',
      })),
    };
    const service = new PaymentsService(repository, gateway, CHECKOUT_CONFIG, TEST_LOGGER);

    await expect(
      service.createCheckout({
        orderId,
        amount: 150_000,
        expiresAt: '2026-12-17T03:20:00.000Z',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(createSpy).not.toHaveBeenCalled();
    expect(repository.payments).toHaveLength(1);
    expect(repository.payments[0]?.status).toBe('pending');
  });

  it('transitions to expired and creates a fresh attempt only when PayOS confirms terminal state with 0 paid', async () => {
    const orderId = randomUUID();
    const firstCode = derivePayosOrderCode(orderId, 0);
    const repository = createFakePaymentsRepository([
      {
        id: randomUUID(),
        orderId,
        amount: 150_000,
        provider: 'payos',
        providerOrderCode: firstCode,
        providerRef: 'payos_old_1',
        checkoutUrl: 'https://pay.payos.vn/web/payos_old_1',
        status: 'pending',
        expiresAt: new Date('2026-12-17T02:55:00.000Z'),
        createdAt: new Date('2026-12-17T02:40:00.000Z'),
        updatedAt: new Date('2026-12-17T02:40:00.000Z'),
      },
    ]);
    const createSpy = vi.fn<PayosGateway['createPaymentLink']>(async (input) => ({
      paymentLinkId: `payos_new_${input.orderCode}`,
      orderCode: input.orderCode,
      amount: input.amount,
      state: 'pending',
      rawStatus: 'PENDING',
      checkoutUrl: `https://pay.payos.vn/web/payos_new_${input.orderCode}`,
    }));
    const gateway: PayosGateway = {
      createPaymentLink: createSpy,
      getPaymentLink: vi.fn<PayosGateway['getPaymentLink']>(async () => ({
        paymentLinkId: 'payos_old_1',
        orderCode: firstCode,
        amount: 150_000,
        amountPaid: 0,
        amountRemaining: 150_000,
        state: 'expired',
        rawStatus: 'EXPIRED',
        checkoutUrl: 'https://pay.payos.vn/web/payos_old_1',
      })),
    };
    const service = new PaymentsService(repository, gateway, CHECKOUT_CONFIG, TEST_LOGGER);

    const next = await service.createCheckout({
      orderId,
      amount: 150_000,
      expiresAt: '2026-12-17T03:20:00.000Z',
    });

    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(repository.payments).toHaveLength(2);
    expect(repository.payments[0]?.status).toBe('expired');
    expect(repository.payments[1]).toMatchObject({
      id: next.paymentId,
      status: 'pending',
      providerOrderCode: derivePayosOrderCode(orderId, 1),
    });
  });

  it.each([
    {
      caseName: 'mismatched orderCode',
      makeRemote: (orderCode: number): PayosPaymentLink => ({
        paymentLinkId: 'payos_paid_1',
        orderCode: orderCode + 1,
        amount: 150_000,
        amountPaid: 150_000,
        amountRemaining: 0,
        state: 'paid',
        rawStatus: 'PAID',
        checkoutUrl: 'https://pay.payos.vn/web/payos_paid_1',
      }),
    },
    {
      caseName: 'mismatched paymentLinkId vs saved providerRef',
      makeRemote: (orderCode: number): PayosPaymentLink => ({
        paymentLinkId: 'payos_different_link_id',
        orderCode,
        amount: 150_000,
        amountPaid: 150_000,
        amountRemaining: 0,
        state: 'paid',
        rawStatus: 'PAID',
        checkoutUrl: 'https://pay.payos.vn/web/payos_different_link_id',
      }),
    },
    {
      caseName: 'mismatched total amount',
      makeRemote: (orderCode: number): PayosPaymentLink => ({
        paymentLinkId: 'payos_paid_1',
        orderCode,
        amount: 120_000,
        amountPaid: 120_000,
        amountRemaining: 0,
        state: 'paid',
        rawStatus: 'PAID',
        checkoutUrl: 'https://pay.payos.vn/web/payos_paid_1',
      }),
    },
    {
      caseName: 'underpaid amountPaid on PAID status',
      makeRemote: (orderCode: number): PayosPaymentLink => ({
        paymentLinkId: 'payos_paid_1',
        orderCode,
        amount: 150_000,
        amountPaid: 100_000,
        amountRemaining: 0,
        state: 'paid',
        rawStatus: 'PAID',
        checkoutUrl: 'https://pay.payos.vn/web/payos_paid_1',
      }),
    },
    {
      caseName: 'non-zero amountRemaining on PAID status',
      makeRemote: (orderCode: number): PayosPaymentLink => ({
        paymentLinkId: 'payos_paid_1',
        orderCode,
        amount: 150_000,
        amountPaid: 150_000,
        amountRemaining: 10_000,
        state: 'paid',
        rawStatus: 'PAID',
        checkoutUrl: 'https://pay.payos.vn/web/payos_paid_1',
      }),
    },
  ])(
    'refuses to record succeeded and keeps pending when PAID link fails verification ($caseName)',
    async ({ makeRemote }) => {
      const orderId = randomUUID();
      const orderCode = derivePayosOrderCode(orderId, 0);
      const repository = createFakePaymentsRepository([
        {
          id: randomUUID(),
          orderId,
          amount: 150_000,
          provider: 'payos',
          providerOrderCode: orderCode,
          providerRef: 'payos_paid_1',
          checkoutUrl: 'https://pay.payos.vn/web/payos_paid_1',
          status: 'pending',
          expiresAt: new Date('2026-12-17T02:55:00.000Z'),
          createdAt: new Date('2026-12-17T02:40:00.000Z'),
          updatedAt: new Date('2026-12-17T02:40:00.000Z'),
        },
      ]);
      const gateway: PayosGateway = {
        createPaymentLink: vi.fn(),
        getPaymentLink: vi.fn(async () => makeRemote(orderCode)),
      };
      const service = new PaymentsService(repository, gateway, CHECKOUT_CONFIG, TEST_LOGGER);

      await expect(
        service.createCheckout({
          orderId,
          amount: 150_000,
          expiresAt: '2026-12-17T03:20:00.000Z',
        }),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);

      expect(repository.payments).toHaveLength(1);
      expect(repository.payments[0]?.status).toBe('pending');
    },
  );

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
        state: 'pending',
        rawStatus: 'PENDING',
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

  it('keeps pending and refuses a new attempt when reconciliation gets HTTP 404 from gateway', async () => {
    const orderId = randomUUID();
    const orderCode = derivePayosOrderCode(orderId, 0);
    const repository = createFakePaymentsRepository([
      {
        id: randomUUID(),
        orderId,
        amount: 150_000,
        provider: 'payos',
        providerOrderCode: orderCode,
        providerRef: null,
        checkoutUrl: null,
        status: 'pending',
        expiresAt: new Date('2026-12-17T02:55:00.000Z'),
        createdAt: new Date('2026-12-17T02:40:00.000Z'),
        updatedAt: new Date('2026-12-17T02:40:00.000Z'),
      },
    ]);
    const createSpy = vi.fn<PayosGateway['createPaymentLink']>();
    const gateway: PayosGateway = {
      createPaymentLink: createSpy,
      getPaymentLink: vi.fn(async () => {
        throw new PayosGatewayError('unavailable', 'PayOS gateway request failed', {
          httpStatus: 404,
        });
      }),
    };
    const service = new PaymentsService(repository, gateway, CHECKOUT_CONFIG, TEST_LOGGER);

    await expect(
      service.createCheckout({
        orderId,
        amount: 150_000,
        expiresAt: '2026-12-17T03:20:00.000Z',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(createSpy).not.toHaveBeenCalled();
    expect(repository.payments).toHaveLength(1);
    expect(repository.payments[0]?.status).toBe('pending');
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
