import type { PaymentEvent, PaymentEventAck } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { PaymentEventsRepository } from '../model/payment-events.repository';
import type { OrdersRepository } from '../model/orders.repository';
import { OrderException } from '../orders.errors';
import type {
  LatePaymentRefunds,
  OrderScreenings,
  OrderTickets,
  OrderTicketDelivery,
} from './orders.ports';
import {
  decidePayment,
  review,
  type PaymentRefund,
  type PaymentReview,
} from './payment-outcome.policy';

type Settlement =
  | { outcome: 'applied' | 'ignored'; reason: null }
  | PaymentReview
  | (PaymentRefund & { cinemaId: string });

export class PaymentEventsService {
  constructor(
    private readonly db: Db,
    private readonly orders: OrdersRepository,
    private readonly screenings: OrderScreenings,
    private readonly tickets: OrderTickets,
    private readonly delivery: OrderTicketDelivery,
    private readonly refunds: LatePaymentRefunds,
  ) {}

  receive(event: PaymentEvent, fingerprint: string): Promise<PaymentEventAck> {
    return this.db.transaction(async (trx) => {
      const orders = this.orders.with(trx);
      const events = new PaymentEventsRepository(trx);
      const receivedAt = await orders.now();
      const previous = await events.lock(event);
      const { eventId, orderId, amount } = event;
      if (previous) {
        if (previous.fingerprint !== fingerprint)
          throw new OrderException('PAYMENT.EVENT_CONFLICT', 'Event ID has different content');
        return { eventId, outcome: previous.outcome, duplicate: true };
      }
      const settlement = await this.settle(trx, orders, events, event);
      const { outcome, reason } = settlement;
      await events.record(event, fingerprint, outcome, reason, receivedAt);
      if (settlement.outcome === 'refund_pending') {
        const { cinemaId, reason } = settlement;
        const receipt = { orderId, cinemaId, paymentEventId: eventId, amount, reason };
        await this.refunds.createForReceipt(trx, receipt);
      }
      return { eventId, outcome, duplicate: false };
    });
  }

  private async settle(
    trx: Knex.Transaction,
    orders: OrdersRepository<Knex.Transaction>,
    events: PaymentEventsRepository,
    event: PaymentEvent,
  ): Promise<Settlement> {
    if (await events.mismatchedPayment(event)) return review('payment_order_mismatch');
    if (event.status !== 'succeeded') return { outcome: 'ignored', reason: null };
    // A second transfer on one link goes to an admin; never apply or refund the same link twice.
    if (await events.settledPayment(event)) return review('duplicate_settlement');

    const { orderId, amount, occurredAt } = event;
    const screening = await orders.screeningOf(orderId);
    if (!screening || !(await this.screenings.lockById(trx, screening.id)))
      return review('unknown_order');
    const order = await orders.lockForPayment(orderId);
    if (!order || order.showtimeId !== screening.id) return review('unknown_order');
    const seats = await orders.lockSeatClaims(orderId);
    const seatsHeld = seats.length > 0 && seats.every((seat) => seat.releasedAt === null);

    const payment = { amount, occurredAt: new Date(occurredAt) };
    const decision = decidePayment(order, payment, seatsHeld, await orders.now());
    const { cinemaId } = order;
    if (decision.outcome === 'refund_pending') return { ...decision, cinemaId };
    if (decision.outcome === 'review') return decision;
    // The hold can still end between that check and this write.
    if (!(await orders.markPaid(orderId, occurredAt)))
      return { outcome: 'refund_pending', reason: 'order_expired', cinemaId };
    await this.issueTickets(
      trx,
      orderId,
      seats.map((seat) => seat.seatId),
    );
    return decision;
  }

  private async issueTickets(trx: Knex.Transaction, orderId: string, seatIds: string[]) {
    const issued = await this.tickets.issueForOrder(trx, orderId, seatIds);
    if (
      issued.length !== seatIds.length ||
      !seatIds.every((id) => issued.some((ticket) => ticket.seatId === id))
    )
      throw new Error('Incomplete ticket issuance');
    await this.delivery.enqueueInitial(trx, orderId);
  }
}
