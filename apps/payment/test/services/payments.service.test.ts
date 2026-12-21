import { FakeGateway, preparation, referenceFor } from '../fakes/gateway';
import {
  GatewayError,
  type PaymentGateway,
  type GatewayLink,
  type CreateLink,
} from '@/services/payments.ports';
import { PaymentAmountMismatchException, PaymentOrderExpiredException } from '@/payments.errors';
import { PaymentsService } from '@/services/payments.service';
import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  createLogger,
  GatewayTimeoutException,
  ServiceUnavailableException,
} from '@repo/backend';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFakePaymentsRepository } from '../fakes/payments.repository';

const TEST_LOGGER = createLogger({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }, 'payment');

describe('PaymentsService', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-17T03:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates a provider checkout link, persists orderId -> providerOrderCode/providerRef, and stays idempotent', async () => {
    const repository = createFakePaymentsRepository();
    const gateway = new FakeGateway();
    const service = new PaymentsService(repository, gateway, TEST_LOGGER);
    const orderId = randomUUID();
    const expiresAt = '2026-12-17T03:15:00.000Z';

    const first = await service.createCheckout({ orderId, amount: 150_000, expiresAt });
    const second = await service.createCheckout({ orderId, amount: 150_000, expiresAt });

    expect(first).toEqual(second);
    expect(first.status).toBe('pending');
    expect(first.checkoutUrl).toMatch(/^https:\/\/example\.org\/fake_/);
    expect(repository.payments).toHaveLength(1);
    expect(repository.payments[0]).toMatchObject({
      id: first.paymentId,
      orderId,
      amount: 150_000,
      provider: 'mock',
      providerRef: `fake_${repository.payments[0]?.providerOrderCode}`,
      checkoutUrl: first.checkoutUrl,
      status: 'pending',
      qr: null,
    });
  });

  it('returns the stored qr when reusing an active payment link', async () => {
    const repository = createFakePaymentsRepository();
    const gateway = new FakeGateway();
    const qr = {
      format: 'url' as const,
      data: 'https://example.org/qr-page',
      bankBin: null,
      accountNumber: null,
      accountName: null,
      transferNote: null,
    };
    const originalCreate = gateway.createLink.bind(gateway);
    gateway.createLink = async (input) => ({ ...(await originalCreate(input)), qr });
    const service = new PaymentsService(repository, gateway, TEST_LOGGER);
    const orderId = randomUUID();
    const expiresAt = '2026-12-17T03:15:00.000Z';

    const first = await service.createCheckout({ orderId, amount: 150_000, expiresAt });
    const second = await service.createCheckout({ orderId, amount: 150_000, expiresAt });

    expect(first.qr).toEqual(qr);
    // The reuse path serves the stored qr without another provider call.
    expect(second.qr).toEqual(qr);
  });

  it('rejects duplicate orderId when requested amount differs', async () => {
    const repository = createFakePaymentsRepository();
    const gateway = new FakeGateway();
    const service = new PaymentsService(repository, gateway, TEST_LOGGER);
    const orderId = randomUUID();
    const expiresAt = '2026-12-17T03:15:00.000Z';

    await service.createCheckout({ orderId, amount: 150_000, expiresAt });

    await expect(
      service.createCheckout({ orderId, amount: 180_000, expiresAt }),
    ).rejects.toBeInstanceOf(PaymentAmountMismatchException);
  });

  it('rejects expired orders before calling provider', async () => {
    const repository = createFakePaymentsRepository();
    const createSpy = vi.fn<PaymentGateway['createLink']>();
    const gateway: PaymentGateway = { ...preparation, createLink: createSpy, findLink: vi.fn() };
    const service = new PaymentsService(repository, gateway, TEST_LOGGER);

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
    let createdInput: CreateLink | undefined;
    let remoteLink: GatewayLink | null = null;
    let shouldTimeout = true;

    const createSpy = vi.fn<PaymentGateway['createLink']>(async (input) => {
      createdInput = input;
      if (shouldTimeout) {
        remoteLink = {
          providerRef: `remote_${input.reference}`,
          reference: input.reference,
          amount: input.amount,
          state: 'pending',

          amountPaid: 0,
          amountRemaining: input.amount,
          checkoutUrl: `https://example.org/remote_${input.reference}`,
        };
        throw new GatewayError('timeout', 'provider request timed out');
      }
      throw new Error('createLink should not be called when link already exists');
    });
    const getSpy = vi.fn<PaymentGateway['findLink']>(async (reference) => {
      expect(reference).toBe(createdInput?.reference);
      return remoteLink;
    });

    const service = new PaymentsService(
      repository,
      { ...preparation, createLink: createSpy, findLink: getSpy },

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
      checkoutUrl: `https://example.org/remote_${stableCode}`,
      qr: null,
    });
  });

  it('distinguishes unknown provider status from confirmed PENDING on retry without providerRef', async () => {
    const orderId = randomUUID();
    const reference = referenceFor(orderId, 0);
    const repository = createFakePaymentsRepository([
      {
        id: randomUUID(),
        orderId,
        amount: 150_000,
        provider: 'mock',
        providerOrderCode: reference,
        providerRef: null,
        checkoutUrl: null,
        status: 'pending',
        qr: null,
        expiresAt: new Date('2026-12-17T03:15:00.000Z'),
        createdAt: new Date('2026-12-17T02:58:00.000Z'),
        updatedAt: new Date('2026-12-17T02:58:00.000Z'),
      },
    ]);
    const createSpy = vi.fn<PaymentGateway['createLink']>();
    const gateway: PaymentGateway = {
      ...preparation,
      createLink: createSpy,
      findLink: vi.fn<PaymentGateway['findLink']>(async () => ({
        providerRef: 'remote_weird_1',
        reference,
        amount: 150_000,
        state: 'unknown',

        checkoutUrl: 'https://example.org/remote_weird_1',
      })),
    };
    const service = new PaymentsService(repository, gateway, TEST_LOGGER);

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
    expect(repository.payments[0]?.providerRef).toBe('remote_weird_1');
  });

  it('keeps status pending and refuses a second link when local expiresAt passed but provider GET still returns PENDING', async () => {
    const repository = createFakePaymentsRepository();
    const createSpy = vi.fn<PaymentGateway['createLink']>(async (input) => ({
      providerRef: `remote_${input.reference}`,
      reference: input.reference,
      amount: input.amount,
      state: 'pending',

      checkoutUrl: `https://example.org/remote_${input.reference}`,
    }));
    const getSpy = vi.fn<PaymentGateway['findLink']>(async (reference) => ({
      providerRef: `remote_${reference}`,
      reference,
      amount: 150_000,
      amountPaid: 0,
      amountRemaining: 150_000,
      state: 'pending',

      checkoutUrl: `https://example.org/remote_${reference}`,
    }));
    const service = new PaymentsService(
      repository,
      { ...preparation, createLink: createSpy, findLink: getSpy },

      TEST_LOGGER,
    );

    const orderId = randomUUID();
    await service.createCheckout({
      orderId,
      amount: 150_000,
      expiresAt: '2026-12-17T03:05:00.000Z',
    });

    // Advance past local expiration while provider still reports PENDING.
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

  it('keeps status pending and refuses a second link when local expiresAt passed and provider GET returns unknown status', async () => {
    const orderId = randomUUID();
    const reference = referenceFor(orderId, 0);
    const repository = createFakePaymentsRepository([
      {
        id: randomUUID(),
        orderId,
        amount: 150_000,
        provider: 'mock',
        providerOrderCode: reference,
        providerRef: 'remote_saved_ref',
        checkoutUrl: 'https://example.org/remote_saved_ref',
        status: 'pending',
        qr: null,
        expiresAt: new Date('2026-12-17T02:55:00.000Z'),
        createdAt: new Date('2026-12-17T02:40:00.000Z'),
        updatedAt: new Date('2026-12-17T02:40:00.000Z'),
      },
    ]);
    const createSpy = vi.fn<PaymentGateway['createLink']>();
    const gateway: PaymentGateway = {
      ...preparation,
      createLink: createSpy,
      findLink: vi.fn<PaymentGateway['findLink']>(async () => ({
        providerRef: 'remote_saved_ref',
        reference,
        amount: 150_000,
        state: 'unknown',

        checkoutUrl: 'https://example.org/remote_saved_ref',
      })),
    };
    const service = new PaymentsService(repository, gateway, TEST_LOGGER);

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

  it('transitions to expired and creates a fresh attempt only when provider confirms terminal state with 0 paid', async () => {
    const orderId = randomUUID();
    const firstCode = referenceFor(orderId, 0);
    const repository = createFakePaymentsRepository([
      {
        id: randomUUID(),
        orderId,
        amount: 150_000,
        provider: 'mock',
        providerOrderCode: firstCode,
        providerRef: 'remote_old_1',
        checkoutUrl: 'https://example.org/remote_old_1',
        status: 'pending',
        qr: null,
        expiresAt: new Date('2026-12-17T02:55:00.000Z'),
        createdAt: new Date('2026-12-17T02:40:00.000Z'),
        updatedAt: new Date('2026-12-17T02:40:00.000Z'),
      },
    ]);
    const createSpy = vi.fn<PaymentGateway['createLink']>(async (input) => ({
      providerRef: `remote_new_${input.reference}`,
      reference: input.reference,
      amount: input.amount,
      state: 'pending',

      checkoutUrl: `https://example.org/remote_new_${input.reference}`,
    }));
    const gateway: PaymentGateway = {
      ...preparation,
      createLink: createSpy,
      findLink: vi.fn<PaymentGateway['findLink']>(async () => ({
        providerRef: 'remote_old_1',
        reference: firstCode,
        amount: 150_000,
        amountPaid: 0,
        amountRemaining: 150_000,
        state: 'expired',

        checkoutUrl: 'https://example.org/remote_old_1',
      })),
    };
    const service = new PaymentsService(repository, gateway, TEST_LOGGER);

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
      providerOrderCode: referenceFor(orderId, 1),
    });
  });

  it.each([
    {
      caseName: 'mismatched reference',
      makeRemote: (reference: string): GatewayLink => ({
        providerRef: 'remote_paid_1',
        reference: reference + 1,
        amount: 150_000,
        amountPaid: 150_000,
        amountRemaining: 0,
        state: 'paid',

        checkoutUrl: 'https://example.org/remote_paid_1',
      }),
    },
    {
      caseName: 'mismatched providerRef vs saved providerRef',
      makeRemote: (reference: string): GatewayLink => ({
        providerRef: 'remote_different_link_id',
        reference,
        amount: 150_000,
        amountPaid: 150_000,
        amountRemaining: 0,
        state: 'paid',

        checkoutUrl: 'https://example.org/remote_different_link_id',
      }),
    },
    {
      caseName: 'mismatched total amount',
      makeRemote: (reference: string): GatewayLink => ({
        providerRef: 'remote_paid_1',
        reference,
        amount: 120_000,
        amountPaid: 120_000,
        amountRemaining: 0,
        state: 'paid',

        checkoutUrl: 'https://example.org/remote_paid_1',
      }),
    },
    {
      caseName: 'underpaid amountPaid on PAID status',
      makeRemote: (reference: string): GatewayLink => ({
        providerRef: 'remote_paid_1',
        reference,
        amount: 150_000,
        amountPaid: 100_000,
        amountRemaining: 0,
        state: 'paid',

        checkoutUrl: 'https://example.org/remote_paid_1',
      }),
    },
    {
      caseName: 'non-zero amountRemaining on PAID status',
      makeRemote: (reference: string): GatewayLink => ({
        providerRef: 'remote_paid_1',
        reference,
        amount: 150_000,
        amountPaid: 150_000,
        amountRemaining: 10_000,
        state: 'paid',

        checkoutUrl: 'https://example.org/remote_paid_1',
      }),
    },
  ])(
    'refuses to record succeeded and keeps pending when PAID link fails verification ($caseName)',
    async ({ makeRemote }) => {
      const orderId = randomUUID();
      const reference = referenceFor(orderId, 0);
      const repository = createFakePaymentsRepository([
        {
          id: randomUUID(),
          orderId,
          amount: 150_000,
          provider: 'mock',
          providerOrderCode: reference,
          providerRef: 'remote_paid_1',
          checkoutUrl: 'https://example.org/remote_paid_1',
          status: 'pending',
          qr: null,
          expiresAt: new Date('2026-12-17T02:55:00.000Z'),
          createdAt: new Date('2026-12-17T02:40:00.000Z'),
          updatedAt: new Date('2026-12-17T02:40:00.000Z'),
        },
      ]);
      const gateway: PaymentGateway = {
        ...preparation,
        createLink: vi.fn(),
        findLink: vi.fn(async () => makeRemote(reference)),
      };
      const service = new PaymentsService(repository, gateway, TEST_LOGGER);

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

  it('retries creation with the same providerOrderCode when reconciliation confirms provider has no record', async () => {
    const repository = createFakePaymentsRepository();
    let failFirstCreate = true;

    const createSpy = vi.fn<PaymentGateway['createLink']>(async (input) => {
      if (failFirstCreate) {
        failFirstCreate = false;
        throw new GatewayError('timeout', 'provider request timed out');
      }
      return {
        providerRef: `remote_retry_${input.reference}`,
        reference: input.reference,
        amount: input.amount,
        state: 'pending',

        checkoutUrl: `https://example.org/remote_retry_${input.reference}`,
      };
    });
    const getSpy = vi.fn<PaymentGateway['findLink']>(async () => null);

    const service = new PaymentsService(
      repository,
      { ...preparation, createLink: createSpy, findLink: getSpy },

      TEST_LOGGER,
    );

    const orderId = randomUUID();
    const expiresAt = '2026-12-17T03:15:00.000Z';

    await expect(
      service.createCheckout({ orderId, amount: 120_000, expiresAt }),
    ).rejects.toBeInstanceOf(GatewayTimeoutException);

    const result = await service.createCheckout({ orderId, amount: 120_000, expiresAt });

    expect(createSpy).toHaveBeenCalledTimes(2);
    expect(createSpy.mock.calls[0]?.[0].reference).toBe(createSpy.mock.calls[1]?.[0].reference);
    expect(getSpy).toHaveBeenCalledExactlyOnceWith(createSpy.mock.calls[0]?.[0].reference);
    expect(result.checkoutUrl).toContain('remote_retry_');
  });

  it('keeps pending and refuses a new attempt when reconciliation gets HTTP 404 from gateway', async () => {
    const orderId = randomUUID();
    const reference = referenceFor(orderId, 0);
    const repository = createFakePaymentsRepository([
      {
        id: randomUUID(),
        orderId,
        amount: 150_000,
        provider: 'mock',
        providerOrderCode: reference,
        providerRef: null,
        checkoutUrl: null,
        status: 'pending',
        qr: null,
        expiresAt: new Date('2026-12-17T02:55:00.000Z'),
        createdAt: new Date('2026-12-17T02:40:00.000Z'),
        updatedAt: new Date('2026-12-17T02:40:00.000Z'),
      },
    ]);
    const createSpy = vi.fn<PaymentGateway['createLink']>();
    const gateway: PaymentGateway = {
      ...preparation,
      createLink: createSpy,
      findLink: vi.fn(async () => {
        throw new GatewayError('unavailable', 'provider gateway request failed', {
          httpStatus: 404,
        });
      }),
    };
    const service = new PaymentsService(repository, gateway, TEST_LOGGER);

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

  it('maps provider config errors to ServiceUnavailableException', async () => {
    const repository = createFakePaymentsRepository();
    const gateway: PaymentGateway = {
      ...preparation,
      createLink: vi.fn(async () => {
        throw new GatewayError('config', 'Invalid credentials', { httpStatus: 401 });
      }),
      findLink: vi.fn(),
    };
    const service = new PaymentsService(repository, gateway, TEST_LOGGER);

    await expect(
      service.createCheckout({
        orderId: randomUUID(),
        amount: 100_000,
        expiresAt: '2026-12-17T03:15:00.000Z',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
