import { paymentEventSchema, type PaymentEvent, type PaymentEventAck } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { openReconciliation } from './reconciliations.repository';

export type RelayClaim = {
  event: PaymentEvent;
  attempt: number;
};

export type RelayCompletion =
  | {
      status: 'relayed';
      outcome: PaymentEventAck['outcome'];
      reconciliationReason: string | null;
    }
  | {
      status: 'pending';
      delaySeconds: number;
      lastError: string;
    }
  | {
      status: 'failed';
      lastError: string;
      reconciliationReason: string;
    };

export class RelayRepository {
  constructor(
    private readonly db: Db,
    private readonly leaseSeconds = 20,
  ) {}

  claim(): Promise<RelayClaim | undefined> {
    return this.db.transaction(async (trx) => {
      const due = await trx('provider_events')
        .where({ relay_status: 'pending' })
        .whereRaw(
          'next_attempt_at <= clock_timestamp() AND (lease_until IS NULL OR lease_until <= clock_timestamp())',
        )
        .orderBy('next_attempt_at', 'asc')
        .orderBy('id', 'asc')
        .forUpdate()
        .skipLocked()
        .first<{ id: string }>('id');
      if (!due) return undefined;

      const [row] = await trx('provider_events')
        .where({ id: due.id })
        .update({
          relay_attempts: trx.raw('relay_attempts + 1'),
          lease_until: trx.raw('clock_timestamp() + make_interval(secs => ?)', [this.leaseSeconds]),
          updated_at: trx.raw('clock_timestamp()'),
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
        event: paymentEventSchema.parse({
          ...event,
          occurredAt: occurredAt.toISOString(),
        }),
      };
    });
  }

  async complete({ attempt, event }: RelayClaim, completion: RelayCompletion): Promise<boolean> {
    return this.db.transaction(async (trx) => {
      // An expired worker must not overwrite a newer claim or an already settled row.
      const current = trx('provider_events').where({
        id: event.eventId,
        relay_status: 'pending',
        relay_attempts: attempt,
      });

      if (completion.status === 'relayed') {
        const updated = await current.update({
          relay_status: 'relayed',
          relay_outcome: completion.outcome,
          relayed_at: trx.raw('clock_timestamp()'),
          lease_until: null,
          last_error: null,
          updated_at: trx.raw('clock_timestamp()'),
        });
        if (updated > 0 && completion.reconciliationReason !== null) {
          await openReconciliation(trx, event.eventId, completion.reconciliationReason);
        }
        return updated > 0;
      }

      if (completion.status === 'pending') {
        const updated = await current.update({
          relay_status: 'pending',
          last_error: completion.lastError,
          lease_until: null,
          next_attempt_at: trx.raw('clock_timestamp() + make_interval(secs => ?)', [
            completion.delaySeconds,
          ]),
          updated_at: trx.raw('clock_timestamp()'),
        });
        return updated > 0;
      }

      const updated = await current.update({
        relay_status: 'failed',
        last_error: completion.lastError,
        lease_until: null,
        updated_at: trx.raw('clock_timestamp()'),
      });
      if (updated > 0) {
        await openReconciliation(trx, event.eventId, completion.reconciliationReason);
      }
      return updated > 0;
    });
  }
}
