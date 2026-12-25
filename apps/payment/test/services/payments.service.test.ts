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
import { createLogger, GatewayTimeoutException, ServiceUnavailableException } from '@repo/backend';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFakePaymentsRepository } from '../fakes/payments.repository';

const TEST_LOGGER = createLogger({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }, 'payment');

describe('PaymentsService', () => {
  it('sends the rounded provider deadline and never extends it on retry', async () => {
    const repo = createFakePaymentsRepository();
    const gateway = Object.assign(new FakeGateway(), {
      checkoutDeadline: (value: Date) => new Date(Math.floor(value.getTime() / 1000) * 1000),
    });
    const issue = vi.spyOn(gateway, 'createLink');
    const service = new PaymentsService(repo, gateway, TEST_LOGGER);
    const input = {
      orderId: randomUUID(),
      amount: 280000,
      expiresAt: '2026-12-17T03:05:00.800Z',
      providerExpiresAt: '2026-12-17T03:06:00.800Z',
    };
    const first = await service.createCheckout(input);
    expect(first.checkoutExpiresAt).toBeUndefined();
    expect(issue.mock.calls[0]![0].expiresAt).toEqual(new Date('2026-12-17T03:06:00Z'));
    vi.setSystemTime(new Date(input.expiresAt));
    await expect(
      service.createCheckout({
        ...input,
        expiresAt: '2026-12-17T03:06:00Z',
        providerExpiresAt: '2026-12-17T03:07:00Z',
      }),
    ).rejects.toBeInstanceOf(PaymentOrderExpiredException);
    expect(issue).toHaveBeenCalledTimes(1);
  });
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

  it('does not issue a link after waiting for a slow gateway', async () => {
    const repository = createFakePaymentsRepository();
    const gateway = new FakeGateway();
    const expiresAt = '2026-12-17T03:01:00.000Z';
    const create = gateway.createLink.bind(gateway);
    vi.spyOn(gateway, 'createLink').mockImplementation(async (input) => {
      const link = await create(input);
      vi.setSystemTime(new Date(expiresAt));
      return link;
    });
    const service = new PaymentsService(repository, gateway, TEST_LOGGER);
    await expect(
      service.createCheckout({ orderId: randomUUID(), amount: 150000, expiresAt }),
    ).rejects.toBeInstanceOf(PaymentOrderExpiredException);
  });

  it('rechecks a cached link and blocks partial or uncertain settlements on every retry', async () => {
    const repo = createFakePaymentsRepository();
    const gateway = new FakeGateway();
    const service = new PaymentsService(repo, gateway, TEST_LOGGER);
    const input = { orderId: randomUUID(), amount: 100, expiresAt: '2026-12-17T03:05:00.000Z' };
    await service.createCheckout(input);
    const link = (await gateway.findLink(repo.payments[0]!.providerOrderCode!))!;
    const find = vi.spyOn(gateway, 'findLink');
    for (const state of ['in_progress', 'failed', 'expired', 'pending'] as const) {
      find.mockResolvedValueOnce({ ...link, state, amountPaid: 50, amountRemaining: 50 });
      await expect(service.createCheckout(input)).rejects.toMatchObject({ code: 'CONFLICT' });
      expect(repo.payments[0]).toMatchObject({ status: 'pending', checkoutUrl: null });
    }
    expect(find).toHaveBeenCalledTimes(4);
    expect(repo.payments).toHaveLength(1);
  });

  it('never rolls over terminal attempts without a verified paid amount', async () => {
    const repo = createFakePaymentsRepository();
    const gateway = new FakeGateway();
    const service = new PaymentsService(repo, gateway, TEST_LOGGER);
    const input = { orderId: randomUUID(), amount: 100, expiresAt: '2026-12-17T03:05:00.000Z' };
    const first = await service.createCheckout(input);
    const link = (await gateway.findLink(repo.payments[0]!.providerOrderCode!))!;
    const find = vi.spyOn(gateway, 'findLink');
    const issue = vi.spyOn(gateway, 'createLink');
    for (const state of ['failed', 'expired'] as const) {
      find.mockResolvedValueOnce({
        ...link,
        state,
        amountPaid: undefined,
        amountRemaining: input.amount,
      });
      await expect(service.createCheckout(input)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      expect(repo.payments[0]).toMatchObject({
        id: first.paymentId,
        status: 'pending',
        checkoutUrl: null,
      });
    }
    expect(issue).not.toHaveBeenCalled();
    expect(repo.payments).toHaveLength(1);
  });

  it('checks the deadline again after a successful database write', async () => {
    const repo = createFakePaymentsRepository();
    const expiresAt = '2026-12-17T03:05:00.000Z';
    const attach = repo.attachProviderLink.bind(repo);
    vi.spyOn(repo, 'attachProviderLink').mockImplementationOnce(async (input) => {
      const saved = await attach(input);
      vi.setSystemTime(new Date(expiresAt));
      return saved;
    });
    const service = new PaymentsService(repo, new FakeGateway(), TEST_LOGGER);
    await expect(
      service.createCheckout({ orderId: randomUUID(), amount: 100, expiresAt }),
    ).rejects.toBeInstanceOf(PaymentOrderExpiredException);
    expect(repo.payments[0]?.status).toBe('pending');
  });

  it('checks the effective deadline on both creation and retry after a slow lookup', async () => {
    const repo = createFakePaymentsRepository();
    const gateway = new FakeGateway();
    const checkoutExpiresAt = '2026-12-17T03:05:00.000Z';
    const input = { orderId: randomUUID(), amount: 100, expiresAt: '2026-12-17T03:05:00.800Z' };
    const service = new PaymentsService(
      repo,
      Object.assign(gateway, { checkoutDeadline: () => new Date(checkoutExpiresAt) }),
      TEST_LOGGER,
    );
    await expect(service.createCheckout(input)).resolves.toMatchObject({ checkoutExpiresAt });
    const find = gateway.findLink.bind(gateway);
    vi.spyOn(gateway, 'findLink').mockImplementationOnce(async (code) => {
      vi.setSystemTime(new Date(checkoutExpiresAt));
      return find(code);
    });
    await expect(service.createCheckout(input)).rejects.toBeInstanceOf(
      PaymentOrderExpiredException,
    );
    expect(repo.payments[0]?.checkoutUrl).toBeNull();
  });

  it('never changes the original deadline after a terminal result, even on a later request', async () => {
    const repo = createFakePaymentsRepository();
    const gateway = new FakeGateway();
    const service = new PaymentsService(repo, gateway, TEST_LOGGER);
    const input = { orderId: randomUUID(), amount: 100, expiresAt: '2026-12-17T03:05:00.000Z' };
    await service.createCheckout(input);
    const link = (await gateway.findLink(repo.payments[0]!.providerOrderCode!))!;
    vi.spyOn(gateway, 'findLink').mockResolvedValue({ ...link, state: 'expired', amountPaid: 0 });
    vi.setSystemTime(new Date(input.expiresAt));
    const retry = { ...input, expiresAt: '2026-12-17T03:15:00.000Z' };
    await expect(service.createCheckout(retry)).rejects.toBeInstanceOf(
      PaymentOrderExpiredException,
    );
    await expect(service.createCheckout(retry)).rejects.toBeInstanceOf(
      PaymentOrderExpiredException,
    );
    expect(repo.payments).toHaveLength(1);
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
        providerExpiresAt: new Date('2026-12-17T03:15:00.000Z'),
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
    const retry = () =>
      service.createCheckout({ orderId, amount: 150000, expiresAt: '2026-12-17T03:15:00.000Z' });
    await expect(retry()).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(repository.payments[0]?.checkoutUrl).toBeNull();
    vi.mocked(gateway.findLink).mockResolvedValueOnce({
      reference,
      providerRef: 'remote_weird_1',
      amount: 150000,
      state: 'pending',
      checkoutUrl: 'https://example.org/recovered',
    });
    await expect(retry()).resolves.toMatchObject({ checkoutUrl: 'https://example.org/recovered' });
    expect(gateway.findLink).toHaveBeenCalledTimes(3);
    expect(createSpy).not.toHaveBeenCalled();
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
    ).rejects.toBeInstanceOf(PaymentOrderExpiredException);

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
        providerExpiresAt: new Date('2026-12-17T02:55:00.000Z'),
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
        expiresAt: new Date('2026-12-17T03:05:00.000Z'),
        providerExpiresAt: new Date('2026-12-17T03:05:00.000Z'),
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
      expiresAt: new Date('2026-12-17T03:05:00.000Z'),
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
          providerExpiresAt: new Date('2026-12-17T02:55:00.000Z'),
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
        providerExpiresAt: new Date('2026-12-17T02:55:00.000Z'),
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

  it('returns qr as null once the payment has settled', async () => {
    const orderId = randomUUID();
    const repository = createFakePaymentsRepository([
      {
        id: randomUUID(),
        orderId,
        amount: 150_000,
        provider: 'mock',
        providerOrderCode: referenceFor(orderId, 0),
        providerRef: 'remote_settled',
        checkoutUrl: 'https://example.org/settled',
        status: 'succeeded',
        qr: {
          format: 'url' as const,
          data: 'https://example.org/qr',
          bankBin: null,
          accountNumber: null,
          accountName: null,
          transferNote: null,
        },
        expiresAt: new Date('2026-12-17T03:20:00.000Z'),
        providerExpiresAt: new Date('2026-12-17T03:20:00.000Z'),
        createdAt: new Date('2026-12-17T03:00:00.000Z'),
        updatedAt: new Date('2026-12-17T03:00:00.000Z'),
      },
    ]);
    const service = new PaymentsService(repository, new FakeGateway(), TEST_LOGGER);

    const result = await service.createCheckout({
      orderId,
      amount: 150_000,
      expiresAt: '2026-12-17T03:15:00.000Z',
    });

    expect(result.status).toBe('succeeded');
    expect(result.qr).toBeNull();
  });

  describe('cancelOrderPayment', () => {
    it('returns cancelled immediately when no payment link was ever created', async () => {
      const repository = createFakePaymentsRepository();
      const gateway = new FakeGateway();
      const cancelSpy = vi.spyOn(gateway, 'cancelLink');
      const service = new PaymentsService(repository, gateway, TEST_LOGGER);

      expect(await service.cancelOrderPayment(randomUUID())).toEqual({ outcome: 'cancelled' });
      expect(cancelSpy).not.toHaveBeenCalled();
    });

    it('cancels an active link when confirmed unpaid (0 VND), saves expired, and repeats idempotently', async () => {
      const repository = createFakePaymentsRepository();
      const gateway = new FakeGateway();
      const service = new PaymentsService(repository, gateway, TEST_LOGGER);
      const orderId = randomUUID();

      await service.createCheckout({
        orderId,
        amount: 150_000,
        expiresAt: '2026-12-17T03:15:00.000Z',
      });

      expect(await service.cancelOrderPayment(orderId)).toEqual({ outcome: 'cancelled' });
      expect(repository.payments[0]).toMatchObject({
        status: 'expired',
        checkoutUrl: null,
        qr: null,
      });

      expect(await service.cancelOrderPayment(orderId)).toEqual({ outcome: 'cancelled' });
    });

    it('returns paid when already succeeded, when gateway reports paid, or when webhook settles mid-cancel', async () => {
      const orderId = randomUUID();
      const repository = createFakePaymentsRepository();
      const gateway: PaymentGateway = {
        ...preparation,
        createLink: async (input) => ({
          providerRef: 'link_race',
          reference: input.reference,
          amount: input.amount,
          state: 'pending',
          checkoutUrl: 'https://example.org/link_race',
        }),
        findLink: async () => null,
        cancelLink: async (reference) => {
          // Simulate concurrent webhook settling the payment while cancelLink is in flight.
          repository.payments[0]!.status = 'succeeded';
          return {
            providerRef: 'link_race',
            reference,
            amount: 150_000,
            state: 'expired',
            amountPaid: 0,
            amountRemaining: 150_000,
            checkoutUrl: 'https://example.org/link_race',
          };
        },
      };
      const service = new PaymentsService(repository, gateway, TEST_LOGGER);

      await service.createCheckout({
        orderId,
        amount: 150_000,
        expiresAt: '2026-12-17T03:15:00.000Z',
      });

      expect(await service.cancelOrderPayment(orderId)).toEqual({ outcome: 'paid' });
      expect(repository.payments[0]?.status).toBe('succeeded');
      expect(await service.cancelOrderPayment(orderId)).toEqual({ outcome: 'paid' });
    });

    it('returns unknown and leaves pending payment untouched on gateway timeout or partial money', async () => {
      const repository = createFakePaymentsRepository();
      let mode: 'timeout' | 'partial' = 'timeout';
      const gateway: PaymentGateway = {
        ...preparation,
        createLink: async (input) => ({
          providerRef: 'link_unknown',
          reference: input.reference,
          amount: input.amount,
          state: 'pending',
          checkoutUrl: 'https://example.org/link_unknown',
        }),
        findLink: async () => null,
        cancelLink: async (reference) => {
          if (mode === 'timeout') throw new GatewayError('timeout', 'PayOS timed out');
          return {
            providerRef: 'link_unknown',
            reference,
            amount: 150_000,
            state: 'in_progress',
            amountPaid: 50_000,
            amountRemaining: 100_000,
            checkoutUrl: 'https://example.org/link_unknown',
          };
        },
      };
      const service = new PaymentsService(repository, gateway, TEST_LOGGER);
      const orderId = randomUUID();

      await service.createCheckout({
        orderId,
        amount: 150_000,
        expiresAt: '2026-12-17T03:15:00.000Z',
      });

      expect(await service.cancelOrderPayment(orderId)).toEqual({ outcome: 'unknown' });
      expect(repository.payments[0]?.status).toBe('pending');

      mode = 'partial';
      expect(await service.cancelOrderPayment(orderId)).toEqual({ outcome: 'unknown' });
      expect(repository.payments[0]?.status).toBe('pending');
    });

    it('returns unknown when an issued link can no longer be found on the gateway', async () => {
      const repository = createFakePaymentsRepository();
      const gateway = new FakeGateway();
      const service = new PaymentsService(repository, gateway, TEST_LOGGER);
      const orderId = randomUUID();
      await service.createCheckout({
        orderId,
        amount: 150_000,
        expiresAt: '2026-12-17T03:15:00.000Z',
      });
      vi.spyOn(gateway, 'cancelLink').mockResolvedValue(null);

      expect(await service.cancelOrderPayment(orderId)).toEqual({ outcome: 'unknown' });
      expect(repository.payments[0]?.status).toBe('pending');
    });

    it('returns unknown and keeps a newer link that another checkout issued mid-cancel', async () => {
      const repository = createFakePaymentsRepository();
      const gateway = new FakeGateway();
      const service = new PaymentsService(repository, gateway, TEST_LOGGER);
      const orderId = randomUUID();
      const input = { orderId, amount: 150_000, expiresAt: '2026-12-17T03:15:00.000Z' };
      await service.createCheckout(input);
      const { cancelLink } = gateway;
      vi.spyOn(gateway, 'cancelLink').mockImplementation(async (reference) => {
        const link = await cancelLink.call(gateway, reference);
        await service.createCheckout(input);
        return link;
      });

      expect(await service.cancelOrderPayment(orderId)).toEqual({ outcome: 'unknown' });
      expect(repository.payments.map((payment) => payment.status).sort()).toEqual([
        'expired',
        'pending',
      ]);
    });
  });
});
