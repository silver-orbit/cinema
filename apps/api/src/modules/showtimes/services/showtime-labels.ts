import type { Knex } from 'knex';
import type { Showtime } from '../model/showtimes.model';
import type { ShowtimeLabels } from './schedule.ports';

export function requiredLabel<T>(
  map: ReadonlyMap<string, T>,
  key: string,
  kind: string,
  showId: string,
): T {
  const value = map.get(key);
  if (value === undefined) throw new Error(`Missing ${kind} ${key} for screening ${showId}`);
  return value;
}

export async function readShowtimeLabels(
  trx: Knex.Transaction,
  shows: readonly Pick<Showtime, 'roomId' | 'movieVersionId'>[],
  { venues: venueReader, films: filmReader }: Pick<ShowtimeLabels, 'venues' | 'films'>,
) {
  const [venues, films] = await Promise.all([
    venueReader.venues(trx, [...new Set(shows.map((s) => s.roomId))]),
    filmReader.films(trx, [...new Set(shows.map((s) => s.movieVersionId))]),
  ]);
  return { venues, films };
}
