import { seedMovies } from '@/db/demo-catalog/movies';
import { seedShowtimes } from '@/db/demo-catalog/showtimes';
import { seedVenues } from '@/db/demo-catalog/venues';
import type { Knex } from 'knex';

/**
 * Cinemas, movies and ten days of screenings, for local and staging only. Run it again to extend
 * the schedule; rows that already exist are never changed.
 */
export async function seed(knex: Knex) {
  if (!process.env.SEED_DEMO_PASSWORD) {
    console.log('Demo catalog seed skipped: SEED_DEMO_PASSWORD is not set');
    return;
  }
  const added = await knex.transaction(async (trx) => {
    const { rows } = await trx.raw<{ rows: { now: Date; today: number }[] }>(
      `SELECT now() AS now, (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - date '1970-01-01' AS today`,
    );
    const { now, today } = rows[0]!;
    const dateAfter = (days: number) =>
      new Date((today + days) * 86_400_000).toISOString().slice(0, 10);
    await seedVenues(trx, dateAfter(0));
    await seedMovies(trx, dateAfter);
    return seedShowtimes(trx, { now, today, dateAfter });
  });
  console.log(`Demo catalog seed: added ${added} screenings`);
}
