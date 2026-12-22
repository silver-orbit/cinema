import type { PaymentEvent, PaymentEventAck } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { PaymentEventsRepository } from '../model/payment-events.repository';
import type { OrdersRepository } from '../model/orders.repository';
import { OrderException } from '../orders.errors';
import type { OrderScreenings, OrderTickets, OrderTicketDelivery } from './orders.ports';

export class PaymentEventsService {
  constructor(
    private readonly db: Db,
    private readonly orders: OrdersRepository,
    private readonly screenings: OrderScreenings,
    private readonly tickets: OrderTickets,
    private readonly delivery: OrderTicketDelivery,
  ) {}

  receive(event: PaymentEvent, fingerprint: string): Promise<PaymentEventAck> {
    return this.db.transaction(async (trx) => {
      const orders = this.orders.with(trx);
      const events = new PaymentEventsRepository(trx);
      const receivedAt = await orders.now();
      const previous = await events.lock(event);
      const { eventId } = event;
      if (previous) {
        if (previous.fingerprint !== fingerprint)
          throw new OrderException('PAYMENT.EVENT_CONFLICT', 'Event ID has different content');
        return { eventId, outcome: previous.outcome, duplicate: true };
      }
      const reason = (await events.mismatchedPayment(event))
        ? 'payment_order_mismatch'
        : event.status === 'succeeded'
          ? await this.apply(trx, orders, event)
          : null;
      const outcome = reason ? 'review' : event.status === 'succeeded' ? 'applied' : 'ignored';
      await events.record(event, fingerprint, outcome, reason, receivedAt);
      return { eventId, outcome, duplicate: false };
    });
  }

  private async apply(
    trx: Knex.Transaction,
    orders: OrdersRepository<Knex.Transaction>,
    event: PaymentEvent,
  ) {
    const { orderId, amount, occurredAt } = event;
    const screening = await orders.screeningOf(orderId);
    if (!screening || !(await this.screenings.lockById(trx, screening.id))) return 'unknown_order';
    const order = await orders.lockForPayment(orderId);
    if (!order || order.showtimeId !== screening.id) return 'unknown_order';
    if (order.status === 'paid') return 'additional_payment';
    if (order.status !== 'pending_payment') return 'order_not_payable';
    if (amount !== order.totalAmount) return 'amount_mismatch';
    const seats = await orders.lockSeatClaims(orderId);
    if (!seats.length || seats.some((row) => row.releasedAt !== null)) return 'seats_released';
    const paid = await orders.markPaid(orderId, occurredAt);
    if (!paid) return 'outside_payment_window';
    const ids = seats.map((row) => row.seatId);
    const issued = await this.tickets.issueForOrder(trx, orderId, ids);
    if (issued.length !== ids.length || !ids.every((id) => issued.some((t) => t.seatId === id)))
      throw new Error('Incomplete ticket issuance');
    await this.delivery.enqueueInitial(trx, orderId);
    return null;
  }
}
