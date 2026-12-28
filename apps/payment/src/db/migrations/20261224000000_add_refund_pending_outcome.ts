import type { Knex } from 'knex';

function outcomeCheck(outcomes: string) {
  return `ALTER TABLE provider_events
    DROP CONSTRAINT provider_events_relay_outcome_check,
    ADD CONSTRAINT provider_events_relay_outcome_check CHECK (relay_outcome IN (${outcomes}))`;
}

export async function up(db: Knex) {
  await db.raw(outcomeCheck(`'applied','ignored','review','refund_pending'`));
}

export async function down(db: Knex) {
  await db.raw('LOCK TABLE provider_events IN ACCESS EXCLUSIVE MODE');
  if (await db('provider_events').where({ relay_outcome: 'refund_pending' }).first('id'))
    throw new Error('Cannot downgrade while refunds are recorded');
  await db.raw(outcomeCheck(`'applied','ignored','review'`));
}
