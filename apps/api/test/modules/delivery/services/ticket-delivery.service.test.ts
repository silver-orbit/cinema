import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { describe, expect, it, vi } from 'vitest';
import type {
  EmailClaim,
  TicketEmailRepository,
} from '@/modules/delivery/model/ticket-email.repository';
import {
  TicketDeliveryService,
  type DeliveryMailer,
  type RefundMailStateReader,
  type RefundOrderMail,
  type RefundOrderMailReader,
  type TicketMailReader,
} from '@/modules/delivery/services/ticket-delivery.service';

const orderMail: RefundOrderMail = {
  to: 'guest@cinema.local',
  bookingCode: 'K7M2P9XQ4T',
  screening: {
    movieTitle: 'Dune: Part Two',
    cinemaName: 'Cinema Q1',
    roomName: 'Hall 1',
    startsAt: '2026-12-26T13:00:00.000Z',
  },
};

function setup(
  claims: EmailClaim[],
  options?: { awaitingAccount?: boolean; order?: RefundOrderMail },
) {
  const queue = [...claims];
  const requests = {
    claim: vi.fn(async () => queue.shift()),
    finish: vi.fn(async () => undefined),
  } as unknown as TicketEmailRepository;

  const db = {
    transaction: vi.fn(async (fn: (trx: Knex.Transaction) => Promise<unknown>) =>
      fn({} as Knex.Transaction),
    ),
  } as unknown as Db;

  const tickets: TicketMailReader = {
    forDelivery: vi.fn(async () => undefined),
  };

  const refundOrders: RefundOrderMailReader = {
    forRefundMail: vi.fn(async () => ('order' in (options ?? {}) ? options?.order : orderMail)),
  };

  const refunds: RefundMailStateReader = {
    isAwaitingAccount: vi.fn(async () => options?.awaitingAccount ?? true),
  };

  const mailer: DeliveryMailer = {
    send: vi.fn(async () => ({ id: '00000000-0000-4000-8000-000000000001' })),
  };

  const service = new TicketDeliveryService(db, requests, tickets, refundOrders, refunds, mailer);
  return { service, requests, refundOrders, refunds, mailer };
}

describe('TicketDeliveryService (refund emails)', () => {
  it('delivers refund-requested with screening info and masked account', async () => {
    const claim: EmailClaim = {
      id: 'req-1',
      orderId: 'order-1',
      kind: 'refund-requested',
      refundId: 'refund-1',
      key: 'idem-1',
      attempts: 1,
      data: {
        amount: 184000,
        percent: 80,
        accountNumberMasked: '******6789',
        reason: null,
        latePaymentReason: null,
        transactionRef: null,
      },
    };
    const { service, mailer, requests } = setup([claim]);

    await service.runBatch();

    expect(mailer.send).toHaveBeenCalledWith({
      to: 'guest@cinema.local',
      template: 'refund-requested',
      idempotencyKey: 'idem-1',
      data: {
        bookingCode: 'K7M2P9XQ4T',
        screening: orderMail.screening,
        amount: 184000,
        percent: 80,
        accountNumberMasked: '******6789',
      },
    });
    expect(requests.finish).toHaveBeenCalledWith(claim, '00000000-0000-4000-8000-000000000001', 2);
  });

  it('delivers refund-completed with transactionRef and masked account', async () => {
    const claim: EmailClaim = {
      id: 'req-2',
      orderId: 'order-1',
      kind: 'refund-completed',
      refundId: 'refund-1',
      key: 'idem-2',
      attempts: 1,
      data: {
        amount: 184000,
        percent: 80,
        accountNumberMasked: '******6789',
        reason: null,
        latePaymentReason: null,
        transactionRef: 'FT26358123456',
      },
    };
    const { service, mailer, requests } = setup([claim]);

    await service.runBatch();

    expect(mailer.send).toHaveBeenCalledWith({
      to: 'guest@cinema.local',
      template: 'refund-completed',
      idempotencyKey: 'idem-2',
      data: {
        bookingCode: 'K7M2P9XQ4T',
        amount: 184000,
        transactionRef: 'FT26358123456',
        accountNumberMasked: '******6789',
      },
    });
    expect(requests.finish).toHaveBeenCalledWith(claim, '00000000-0000-4000-8000-000000000001', 2);
  });

  it('skips refund-account-needed when refund is no longer awaiting_account', async () => {
    const claim: EmailClaim = {
      id: 'req-3',
      orderId: 'order-1',
      kind: 'refund-account-needed',
      refundId: 'refund-1',
      key: 'idem-3',
      attempts: 1,
      data: {
        amount: 230000,
        percent: 100,
        accountNumberMasked: null,
        reason: null,
        latePaymentReason: 'order_expired',
        transactionRef: null,
      },
    };
    const { service, mailer, requests } = setup([claim], { awaitingAccount: false });

    await service.runBatch();

    expect(mailer.send).not.toHaveBeenCalled();
    expect(requests.finish).toHaveBeenCalledWith(
      claim,
      undefined,
      undefined,
      'refund_not_awaiting_account',
    );
  });

  it('schedules retry with the same idempotency key when notification call fails', async () => {
    const claim: EmailClaim = {
      id: 'req-4',
      orderId: 'order-1',
      kind: 'refund-account-needed',
      refundId: 'refund-1',
      key: 'idem-4',
      attempts: 2,
      data: {
        amount: 184000,
        percent: 80,
        accountNumberMasked: '******6789',
        reason: 'Wrong account number',
        latePaymentReason: null,
        transactionRef: null,
      },
    };
    const { service, mailer, requests } = setup([claim], { awaitingAccount: true });
    vi.mocked(mailer.send).mockRejectedValueOnce(new Error('network timeout'));

    await service.runBatch();

    expect(mailer.send).toHaveBeenCalledWith({
      to: 'guest@cinema.local',
      template: 'refund-account-needed',
      idempotencyKey: 'idem-4',
      data: {
        bookingCode: 'K7M2P9XQ4T',
        amount: 184000,
        reason: 'Wrong account number',
        latePaymentReason: null,
      },
    });
    expect(requests.finish).toHaveBeenCalledWith(claim, undefined, 5);
  });
});
