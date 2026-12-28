import type { Knex } from 'knex';
import type { PaymentEvent, PaymentEventAck } from '@repo/backend';

export class PaymentEventsRepository {
  constructor(private readonly trx: Knex.Transaction) {}

  async lock(event: PaymentEvent) {
    // Separate lock namespaces also serialize conflicting events across screenings.
    for (const [namespace, id] of [
      ['event', event.eventId],
      ['payment', event.paymentId],
    ] as const) {
      await this.trx.raw(
        'SELECT pg_advisory_xact_lock(hashtext(current_schema() || ?::text), hashtext(?::text))',
        [namespace, id.toLowerCase()],
      );
    }
    return this.trx('payment_events')
      .where({ event_id: event.eventId })
      .first<{ fingerprint: string; outcome: PaymentEventAck['outcome'] }>(
        'fingerprint',
        'outcome',
      );
  }

  async mismatchedPayment(event: PaymentEvent) {
    return Boolean(
      await this.trx('payment_events')
        .where({ payment_id: event.paymentId })
        .whereNot({ order_id: event.orderId })
        .first('event_id'),
    );
  }

  /** Whether this payment already paid for the order or is already being returned. */
  async settledPayment(event: PaymentEvent) {
    return Boolean(
      await this.trx('payment_events')
        .where({ payment_id: event.paymentId })
        .whereIn('outcome', ['applied', 'refund_pending'])
        .first('event_id'),
    );
  }

  async record(
    event: PaymentEvent,
    fingerprint: string,
    outcome: PaymentEventAck['outcome'],
    reason: string | null,
    receivedAt: Date,
  ) {
    await this.trx('payment_events').insert({
      event_id: event.eventId,
      payment_id: event.paymentId,
      order_id: event.orderId,
      status: event.status,
      amount: event.amount,
      currency: event.currency,
      occurred_at: event.occurredAt,
      received_at: receivedAt,
      fingerprint,
      outcome,
      reason,
    });
  }
}
