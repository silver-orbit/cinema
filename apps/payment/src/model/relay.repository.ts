import { paymentEventSchema, type PaymentEvent, type PaymentEventAck } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { openReconciliation } from './reconciliations.repository';

export type RelayClaim = { event: PaymentEvent; attempt: number };
export type RelayResult =
  { ack: PaymentEventAck } | { error: string; retry: boolean; retryAfter?: number };
const BACKOFF_SECONDS = [2, 5, 10, 20, 60, 300, 900];

export class RelayRepository {
  constructor(private readonly db: Db) {}
  claim() {
    return this.db.transaction(async (trx) => {
      const due = await trx('provider_events')
        .where({ relay_status: 'pending' })
        .whereRaw('next_attempt_at <= now() AND (lease_until IS NULL OR lease_until <= now())')
        .orderBy('next_attempt_at')
        .orderBy('id')
        .forUpdate()
        .skipLocked()
        .first<{ id: string }>('id');
      if (!due) return;
      const [row] = await trx('provider_events')
        .where({ id: due.id })
        .update({
          relay_attempts: trx.raw('relay_attempts+1'),
          lease_until: trx.raw("now()+interval '20 seconds'"),
        })
        .returning<(Omit<PaymentEvent, 'occurredAt'> & { occurredAt: Date; attempt: number })[]>([
          'id as eventId',
          'payment_id as paymentId',
          'order_id as orderId',
          'next_payment_status as status',
          'amount',
          'currency',
          'occurred_at as occurredAt',
          'relay_attempts as attempt',
        ]);
      if (!row) throw new Error('Missing relay claim');
      const { attempt, occurredAt, ...event } = row;
      return {
        attempt,
        event: paymentEventSchema.parse({ ...event, occurredAt: occurredAt.toISOString() }),
      };
    });
  }

  async complete({ attempt, event }: RelayClaim, result: RelayResult) {
    await this.db.transaction(async (trx) => {
      // An expired worker must not overwrite a newer claim.
      const current = trx('provider_events').where({
        id: event.eventId,
        relay_status: 'pending',
        relay_attempts: attempt,
      });
      if ('ack' in result) {
        const updated = await current.update({
          relay_status: 'relayed',
          relay_outcome: result.ack.outcome,
          relayed_at: trx.fn.now(),
          lease_until: null,
          last_error: null,
          updated_at: trx.fn.now(),
        });
        if (updated && result.ack.outcome === 'review')
          await openReconciliation(trx, event.eventId, 'core_review');
        return;
      }
      const delay = result.retry ? BACKOFF_SECONDS[attempt - 1] : undefined;
      const updated = await current.update({
        relay_status: delay ? 'pending' : 'failed',
        last_error: result.error,
        lease_until: null,
        next_attempt_at: trx.raw('now()+make_interval(secs => ?)', [
          Math.max(delay ?? 0, result.retryAfter ?? 0),
        ]),
        updated_at: trx.fn.now(),
      });
      if (updated && !delay) await openReconciliation(trx, event.eventId, result.error);
    });
  }
}
