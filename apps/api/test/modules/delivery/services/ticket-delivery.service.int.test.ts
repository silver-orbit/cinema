import { createAuditLogsModule, type Operator } from '@/modules/audit-logs';
import { createDeliveryModule } from '@/modules/delivery';
import type { DeliveryEmailInput } from '@/modules/delivery/services/ticket-delivery.service';
import { createOrdersModule, type HistoryScope } from '@/modules/orders';
import { OrdersRepository } from '@/modules/orders/model/orders.repository';
import { OrderCancellationService } from '@/modules/orders/services/order-cancellation.service';
import { OrderTicketsService } from '@/modules/orders/services/order-tickets.service';
import { createRefundsModule } from '@/modules/refunds';
import { RefundsRepository } from '@/modules/refunds/model/refunds.repository';
import { RefundRequestsService } from '@/modules/refunds/services/refund-requests.service';
import { StaffRefundsService } from '@/modules/refunds/services/staff-refunds.service';
import { createShowtimesModule } from '@/modules/showtimes';
import { createTicketsModule } from '@/modules/tickets';
import { createUsersModule } from '@/modules/users';
import { sendEmailBodySchema } from '@repo/backend';
import type { BankAccount } from '@repo/contracts';
import { useTestDb } from '@test/support/database';
import { seedPaidOrder } from '@test/support/factories/orders';
import { makeUserRow } from '@test/support/factories/users';
import { createHash, randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

const { db } = useTestDb();

const ACCOUNT_1: BankAccount = {
  bankBin: '970436',
  accountNumber: '0123456789',
  accountName: 'NGUYEN VAN AN',
};
const ACCOUNT_2: BankAccount = {
  bankBin: '970415',
  accountNumber: '9988776655',
  accountName: 'NGUYEN VAN AN',
};
const ACCOUNT_3: BankAccount = {
  bankBin: '970422',
  accountNumber: '5566774321',
  accountName: 'NGUYEN VAN AN',
};

function wireHarness(
  sendEmail: (input: DeliveryEmailInput) => Promise<{ id: string } | undefined>,
) {
  const delivery = createDeliveryModule(db);
  const orders = createOrdersModule(db);
  const showtimes = createShowtimesModule(db);
  const tickets = createTicketsModule(db, orders.ticketHolders);
  const users = createUsersModule(db);
  const audit = createAuditLogsModule(db).wire({ actors: users.actors }).writer;
  const refunds = createRefundsModule(db, delivery.requests);

  const ordersRepo = new OrdersRepository(db);
  const refundsRepo = new RefundsRepository();
  const ticketReader = new OrderTicketsService(ordersRepo, tickets.issuance);
  const cancellations = new OrderCancellationService(
    ordersRepo,
    showtimes.screenings,
    tickets.issuance,
  );

  const refundRequests = new RefundRequestsService(
    db,
    refundsRepo,
    cancellations,
    delivery.requests,
  );
  const staffRefunds = new StaffRefundsService(
    db,
    refundsRepo,
    orders.refundedOrders,
    users.staffNames,
    { transferNotes: async () => [] },
    delivery.requests,
    audit,
  );
  const worker = () =>
    delivery.wire({
      tickets: ticketReader,
      refundOrders: orders.refundMailOrders,
      refunds: refunds.mailState,
      mailer: { send: sendEmail },
    }).ticketDelivery;

  return {
    tickets: tickets.issuance,
    latePayments: refunds.latePayments,
    refundRequests,
    staffRefunds,
    worker,
  };
}

async function seedStaffOperator(cinemaId: string): Promise<Operator> {
  const staff = makeUserRow({ full_name: 'Staff Cinema' });
  await db('users').insert({ ...staff, role: 'staff', cinema_id: cinemaId });
  return {
    auth: {
      userId: staff.id,
      sessionId: randomUUID(),
      role: 'staff',
      cinemaId,
    },
    actor: {
      actorId: staff.id,
      ipAddress: '127.0.0.1',
      requestId: randomUUID(),
    },
  };
}

describe('refund status email delivery', () => {
  it('sends refund-requested, two refund-account-needed emails when the account is wrong twice, and refund-completed', async () => {
    const sent: DeliveryEmailInput[] = [];
    const sendEmail = vi.fn(async (input: DeliveryEmailInput) => {
      sendEmailBodySchema.parse(input);
      sent.push(input);
      return { id: randomUUID() };
    });
    const { tickets, refundRequests, staffRefunds, worker } = wireHarness(sendEmail);

    const paid = await seedPaidOrder(db);
    await db.transaction((trx) => tickets.issueForOrder(trx, paid.orderId, paid.seatIds));
    const operator = await seedStaffOperator(paid.cinemaId);
    const scope: HistoryScope = { guestEmail: paid.order.contactEmail, bookingCode: null };

    // 1. Customer cancels paid order -> refund-requested
    const created = await refundRequests.request(scope, paid.orderId, {
      version: 3,
      account: ACCOUNT_1,
    });
    await worker().runBatch();

    expect(sent).toHaveLength(1);
    expect(sent[0]).toEqual({
      to: paid.order.contactEmail,
      template: 'refund-requested',
      idempotencyKey: expect.any(String),
      data: {
        bookingCode: paid.order.bookingCode,
        screening: {
          movieTitle: paid.order.movieTitle,
          cinemaName: paid.order.cinemaName,
          roomName: paid.order.roomName,
          startsAt: paid.order.startAt.toISOString(),
        },
        amount: 168000,
        percent: 80,
        accountNumberMasked: '******6789',
      },
    });

    // 2. First wrong account -> 1st refund-account-needed (full number in reason is masked)
    await staffRefunds.reportWrongAccount(
      created.id,
      'Bank rejected account 0123 456 789',
      operator,
    );
    await worker().runBatch();

    // 3. Customer re-submits account, second wrong account -> 2nd refund-account-needed
    await refundRequests.submitAccount(scope, paid.orderId, created.id, ACCOUNT_2);
    await staffRefunds.reportWrongAccount(created.id, 'Account holder name mismatch', operator);
    await worker().runBatch();

    const accountNeededMails = sent.filter((m) => m.template === 'refund-account-needed');
    expect(accountNeededMails).toHaveLength(2);
    expect(accountNeededMails[0]?.idempotencyKey).not.toBe(accountNeededMails[1]?.idempotencyKey);
    expect(accountNeededMails[0]?.data).toEqual({
      bookingCode: paid.order.bookingCode,
      amount: 168000,
      reason: 'Bank rejected account ******6789',
      latePaymentReason: null,
    });
    expect(accountNeededMails[1]?.data).toEqual({
      bookingCode: paid.order.bookingCode,
      amount: 168000,
      reason: 'Account holder name mismatch',
      latePaymentReason: null,
    });

    // 4. Customer submits valid account, staff completes transfer -> refund-completed
    await refundRequests.submitAccount(scope, paid.orderId, created.id, ACCOUNT_3);
    await staffRefunds.complete(
      created.id,
      {
        sentTo: { bankBin: ACCOUNT_3.bankBin, accountNumberLast4: '4321' },
        transactionRef: 'FT26360999888',
        note: null,
      },
      operator,
    );
    await worker().runBatch();

    expect(sent).toHaveLength(4);
    expect(sent[3]).toEqual({
      to: paid.order.contactEmail,
      template: 'refund-completed',
      idempotencyKey: expect.any(String),
      data: {
        bookingCode: paid.order.bookingCode,
        amount: 168000,
        transactionRef: 'FT26360999888',
        accountNumberMasked: '******4321',
      },
    });
    expect(JSON.stringify(sent)).not.toContain(ACCOUNT_1.accountNumber);
    expect(JSON.stringify(sent)).not.toContain(ACCOUNT_2.accountNumber);
    expect(JSON.stringify(sent)).not.toContain(ACCOUNT_3.accountNumber);
  });

  it('skips a queued refund-account-needed email once the refund has left awaiting_account', async () => {
    const sendEmail = vi.fn(async () => ({ id: randomUUID() }));
    const { latePayments, refundRequests, worker } = wireHarness(sendEmail);

    const paid = await seedPaidOrder(db);
    const paymentEventId = randomUUID();
    await db('payment_events').insert({
      event_id: paymentEventId,
      payment_id: randomUUID(),
      order_id: paid.orderId,
      fingerprint: createHash('sha256').update(paymentEventId).digest('hex'),
      status: 'succeeded',
      amount: 210000,
      currency: 'VND',
      occurred_at: new Date(),
      outcome: 'refund_pending',
      reason: 'additional_payment',
    });

    await db.transaction((trx) =>
      latePayments.createForReceipt(trx, {
        orderId: paid.orderId,
        cinemaId: paid.cinemaId,
        paymentEventId,
        amount: 210000,
        reason: 'additional_payment',
      }),
    );

    const refundRow = await db('refunds')
      .where({ order_id: paid.orderId })
      .first<{ id: string }>('id');
    const scope: HistoryScope = { guestEmail: paid.order.contactEmail, bookingCode: null };

    // Customer submits account before the mail worker processes the queued row.
    await refundRequests.submitAccount(scope, paid.orderId, refundRow!.id, ACCOUNT_1);

    await worker().runBatch();

    expect(sendEmail).not.toHaveBeenCalled();
    const mailRow = await db('ticket_email_requests')
      .where({ refund_id: refundRow!.id, kind: 'refund-account-needed' })
      .first<{ status: string; last_error: string }>('status', 'last_error');
    expect(mailRow).toEqual({
      status: 'failed',
      last_error: 'refund_not_awaiting_account',
    });
  });

  it('prevents duplicate sends across concurrent workers or restarts and leaves refund status untouched on failure', async () => {
    const sendEmail = vi
      .fn<(input: DeliveryEmailInput) => Promise<{ id: string } | undefined>>()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ id: randomUUID() });
    const { tickets, refundRequests, staffRefunds, worker } = wireHarness(sendEmail);

    const paid = await seedPaidOrder(db);
    await db.transaction((trx) => tickets.issueForOrder(trx, paid.orderId, paid.seatIds));
    const operator = await seedStaffOperator(paid.cinemaId);
    const scope: HistoryScope = { guestEmail: paid.order.contactEmail, bookingCode: null };

    const created = await refundRequests.request(scope, paid.orderId, {
      version: 3,
      account: ACCOUNT_1,
    });

    // Two concurrent workers race on the first attempt; notification returns undefined.
    await Promise.all([worker().runBatch(), worker().runBatch()]);
    expect(sendEmail).toHaveBeenCalledTimes(1);

    // Failed send must never alter the refund status.
    const unchanged = await db('refunds')
      .where({ id: created.id })
      .first<{ status: string }>('status');
    expect(unchanged?.status).toBe('requested');

    // Even if the refund moves on before retry, the retry reuses the original key and snapshot.
    await staffRefunds.complete(
      created.id,
      {
        sentTo: { bankBin: ACCOUNT_1.bankBin, accountNumberLast4: '6789' },
        transactionRef: 'FT26360111222',
        note: null,
      },
      operator,
    );
    // Keep only the first `refund-requested` row due now so we isolate its retry under concurrency.
    await db('ticket_email_requests')
      .where({ kind: 'refund-completed' })
      .update({ next_attempt_at: db.raw("now() + interval '10 minutes'") });
    await db('ticket_email_requests')
      .where({ kind: 'refund-requested' })
      .update({ next_attempt_at: db.raw("now() - interval '1 second'"), lease_until: null });

    await Promise.all([worker().runBatch(), worker().runBatch()]);

    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(sendEmail.mock.calls[0]).toEqual(sendEmail.mock.calls[1]);
    const requestedRow = await db('ticket_email_requests')
      .where({ kind: 'refund-requested', refund_id: created.id })
      .first<{ status: string; attempts: number }>('status', 'attempts');
    expect(requestedRow).toEqual({ status: 'accepted', attempts: 2 });
  });
});
