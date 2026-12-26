import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { OnceAuditWriter, Operator } from '@/modules/audit-logs';
import { AdminReconciliationsService } from '@/modules/reconciliations/services/admin-reconciliations.service';
import type {
  ReconciledOrders,
  ReconciliationClient,
  ReconciliationStaff,
} from '@/modules/reconciliations/services/reconciliations.ports';
import {
  ReconciliationAlreadyClosedException,
  ServiceUnavailableException,
  type ReconciliationCase,
  type ReconciliationDetailDto,
} from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';

const fakeTrx = {} as Knex.Transaction;
const fakeDb = {
  transaction: vi.fn((cb: (trx: Knex.Transaction) => Promise<unknown>) => cb(fakeTrx)),
} as unknown as Db;

function makeCase(overrides: Partial<ReconciliationCase> = {}): ReconciliationCase {
  return {
    id: randomUUID(),
    eventId: randomUUID(),
    paymentId: randomUUID(),
    orderId: randomUUID(),
    reason: 'partial_amount',
    expectedAmount: 230_000,
    receivedAmount: 200_000,
    status: 'pending',
    resolution: null,
    note: null,
    resolvedBy: null,
    resolvedAt: null,
    createdAt: '2026-12-24T02:58:00.000Z',
    ...overrides,
  };
}

function makeDetail(overrides: Partial<ReconciliationDetailDto> = {}): ReconciliationDetailDto {
  return {
    ...makeCase(),
    occurredAt: '2026-12-24T02:57:30.000Z',
    providerRefSuffix: 'a1b2c3',
    ...overrides,
  };
}

function makeOperator(adminId = randomUUID()): Operator {
  return {
    auth: { userId: adminId, sessionId: randomUUID(), role: 'admin' },
    actor: { actorId: adminId, ipAddress: '127.0.0.1', requestId: 'req-close-1' },
  };
}

describe('AdminReconciliationsService', () => {
  it('enriches bookingCode and cinemaName in one batch call and skips DB when all cases are unlinked', async () => {
    const orderA = randomUUID();
    const orderB = randomUUID();
    const client: ReconciliationClient = {
      listReconciliations: vi
        .fn()
        .mockResolvedValueOnce({
          items: [
            makeCase({ orderId: orderA }),
            makeCase({ orderId: orderA }),
            makeCase({ orderId: null, paymentId: null, expectedAmount: null }),
            makeCase({ orderId: orderB }),
          ],
          page: 1,
          limit: 20,
          total: 4,
        })
        .mockResolvedValueOnce({
          items: [makeCase({ orderId: null, paymentId: null, expectedAmount: null })],
          page: 1,
          limit: 20,
          total: 1,
        }),
      getReconciliation: vi.fn(),
      closeReconciliation: vi.fn(),
    };
    const summarizeByIds = vi.fn().mockResolvedValue(
      new Map([
        [
          orderA,
          {
            orderId: orderA,
            cinemaId: randomUUID(),
            bookingCode: 'K7M2P9XQ4T',
            cinemaName: 'Cinema Q1',
          },
        ],
      ]),
    );
    const orders: ReconciledOrders = {
      summarizeByIds,
      findContactById: vi.fn(),
      findSettledOutcome: vi.fn(),
    };
    const staff: ReconciliationStaff = { names: vi.fn() };
    const audit: OnceAuditWriter = { recordOnce: vi.fn() };

    const service = new AdminReconciliationsService(fakeDb, client, orders, staff, audit);
    const page = await service.list({ page: 1, limit: 20, status: 'pending' }, 'req-list-1');

    expect(summarizeByIds).toHaveBeenCalledTimes(1);
    expect(summarizeByIds).toHaveBeenCalledWith(fakeTrx, [orderA, orderB]);
    expect(page.items[0]?.order?.bookingCode).toBe('K7M2P9XQ4T');
    expect(page.items[2]?.order).toBeNull();
    expect(page.items[3]?.order).toBeNull();

    await service.list({ page: 1, limit: 20, status: 'pending' });
    expect(summarizeByIds).toHaveBeenCalledTimes(1);
  });

  it('surfaces settledPaymentOutcome warnings and handles unlinked cases cleanly', async () => {
    const orderId = randomUUID();
    const paymentId = randomUUID();
    const cinemaId = randomUUID();
    const client: ReconciliationClient = {
      listReconciliations: vi.fn(),
      getReconciliation: vi
        .fn()
        .mockResolvedValueOnce(makeDetail({ orderId, paymentId }))
        .mockResolvedValueOnce(
          makeDetail({ orderId: null, paymentId: null, expectedAmount: null }),
        ),
      closeReconciliation: vi.fn(),
    };
    const orders: ReconciledOrders = {
      summarizeByIds: vi.fn(),
      findContactById: vi.fn().mockResolvedValue({
        orderId,
        cinemaId,
        bookingCode: 'K7M2P9XQ4T',
        cinemaName: 'Cinema Q1',
        customerName: 'Nguyen Van An',
        customerEmail: 'an@example.com',
      }),
      findSettledOutcome: vi.fn().mockResolvedValue('refund_pending'),
    };
    const staff: ReconciliationStaff = { names: vi.fn() };
    const audit: OnceAuditWriter = { recordOnce: vi.fn() };

    const service = new AdminReconciliationsService(fakeDb, client, orders, staff, audit);
    const linked = await service.get(randomUUID());
    expect(linked.settledPaymentOutcome).toBe('refund_pending');
    expect(linked.order?.customerEmail).toBe('an@example.com');

    const unlinked = await service.get(randomUUID());
    expect(unlinked.order).toBeNull();
    expect(unlinked.settledPaymentOutcome).toBeNull();
  });

  it('passes signed-in admin as resolvedBy, records audit after Payment confirms and skips audit on Payment errors', async () => {
    const adminId = randomUUID();
    const caseId = randomUUID();
    const operator = makeOperator(adminId);

    const closeReconciliation = vi
      .fn()
      .mockRejectedValueOnce(new ServiceUnavailableException())
      .mockRejectedValueOnce(new ReconciliationAlreadyClosedException())
      .mockResolvedValueOnce(
        makeDetail({
          id: caseId,
          orderId: null,
          paymentId: null,
          expectedAmount: null,
          status: 'resolved',
          resolution: 'refunded',
          note: 'Refunded manually',
          resolvedBy: adminId,
          resolvedAt: '2026-12-24T03:00:00.000Z',
        }),
      );

    const client: ReconciliationClient = {
      listReconciliations: vi.fn(),
      getReconciliation: vi.fn(),
      closeReconciliation,
    };
    const orders: ReconciledOrders = {
      summarizeByIds: vi.fn(),
      findContactById: vi.fn(),
      findSettledOutcome: vi.fn(),
    };
    const staff: ReconciliationStaff = {
      names: vi.fn().mockResolvedValue(new Map([[adminId, 'Admin One']])),
    };
    const record = vi.fn().mockResolvedValue(undefined);
    const audit: OnceAuditWriter = { recordOnce: record };

    const service = new AdminReconciliationsService(fakeDb, client, orders, staff, audit);

    await expect(
      service.close(
        caseId,
        { status: 'resolved', resolution: 'refunded', note: 'Refunded manually' },
        operator,
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(record).not.toHaveBeenCalled();

    await expect(
      service.close(
        caseId,
        { status: 'resolved', resolution: 'refunded', note: 'Refunded manually' },
        operator,
      ),
    ).rejects.toBeInstanceOf(ReconciliationAlreadyClosedException);
    expect(record).not.toHaveBeenCalled();

    const closed = await service.close(
      caseId,
      { status: 'resolved', resolution: 'refunded', note: 'Refunded manually' },
      operator,
    );
    expect(closeReconciliation).toHaveBeenLastCalledWith(
      caseId,
      {
        status: 'resolved',
        resolution: 'refunded',
        note: 'Refunded manually',
        resolvedBy: adminId,
      },
      'req-close-1',
    );
    expect(closed.resolvedBy).toBe('Admin One');
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(fakeTrx, {
      actorId: adminId,
      ipAddress: '127.0.0.1',
      requestId: 'req-close-1',
      action: 'reconciliation.close',
      targetType: 'reconciliation',
      targetId: caseId,
      cinemaId: null,
      changes: {
        status: ['pending', 'resolved'],
        resolution: [null, 'refunded'],
      },
    });
  });
});
