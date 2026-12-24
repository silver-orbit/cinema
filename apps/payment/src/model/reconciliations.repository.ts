import type { Knex } from 'knex';

// The caller decides whether an event needs manual review in the same transaction.
export async function openReconciliation(trx: Knex.Transaction, eventId: string, reason: string) {
  const result = await trx.raw<{ rows: { id: string }[] }>(
    `
    INSERT INTO reconciliations (event_id, payment_id, order_id, reason, expected_amount, received_amount)
    SELECT e.id, e.payment_id, e.order_id, ?, p.amount, e.amount
    FROM provider_events e LEFT JOIN payments p ON p.id = e.payment_id
    WHERE e.id = ?
    ON CONFLICT (event_id) DO NOTHING
    RETURNING id
  `,
    [reason, eventId],
  );
  if (result.rows[0]) return result.rows[0].id;

  // A replay must never reopen a closed case or overwrite its original evidence.
  const existing = await trx('reconciliations')
    .where({ event_id: eventId })
    .first<{ id: string }>('id');
  if (!existing) throw new Error('Missing provider event for reconciliation');
  return existing.id;
}
