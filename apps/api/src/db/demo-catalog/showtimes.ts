import type { Knex } from 'knex';
import { MOVIE_IDS } from './movies';
import { seedId } from './seed-rows';
import { ROOM_IDS } from './venues';

const DAYS = 10;
const HOURS = [9, 13, 17, 21];
const PREROLL_MINUTES = 10;
const CLEANUP_MINUTES = 15;
const MINUTE = 60_000;

type Room = {
  id: string;
  cinemaId: string;
  layoutId: string;
  experience: string;
  dimension: string;
};
type Version = {
  id: string;
  movieId: string;
  dimension: string;
  experience: string;
  duration: number;
  release: string;
};

/**
 * Fills the next days of the demo rooms. Reads rooms and movies back, so a closed room or an
 * archived movie gets nothing. A slot that is taken stays as it is.
 */
export async function seedShowtimes(
  trx: Knex.Transaction,
  { today, now, dateAfter }: { today: number; now: Date; dateAfter: (days: number) => string },
) {
  const rooms = await trx('rooms as r')
    .join('cinemas as c', 'c.id', 'r.cinema_id')
    .join('room_layouts as l', 'l.room_id', 'r.id')
    .whereIn('r.id', ROOM_IDS)
    .where({ 'r.status': 'active', 'c.status': 'active', 'l.status': 'published' })
    .select<Room[]>(
      'r.id',
      'r.cinema_id as cinemaId',
      'l.id as layoutId',
      trx.raw('r.experiences[1] AS experience'),
      trx.raw(`CASE WHEN r.supports_3d THEN '3D' ELSE '2D' END AS dimension`),
    );
  const versions = await trx('movie_versions as v')
    .join('movies as m', 'm.id', 'v.movie_id')
    .whereIn('m.id', MOVIE_IDS)
    .where({ 'm.status': 'published', 'v.status': 'active' })
    .select<Version[]>(
      'v.id',
      'v.movie_id as movieId',
      'v.dimension',
      'v.experience',
      'm.duration_minutes as duration',
      trx.raw('m.release_date::text AS release'),
    );
  const order = new Map(MOVIE_IDS.map((id, i) => [id, i]));
  versions.sort((a, b) => order.get(a.movieId)! - order.get(b.movieId)!);

  const shows = [];
  for (let offset = 0; offset < DAYS; offset++) {
    const day = today + offset;
    for (const room of rooms) {
      const playable = versions.filter(
        (v) =>
          v.dimension === room.dimension &&
          v.experience === room.experience &&
          v.release <= dateAfter(offset),
      );
      if (!playable.length) continue;
      for (const [slot, hour] of HOURS.entries()) {
        const start = vietnamTime(day, hour);
        if (start <= now) continue;
        const position = ROOM_IDS.indexOf(room.id) * HOURS.length + slot;
        const version = playable[(day + position) % playable.length]!;
        const end = after(start, PREROLL_MINUTES + version.duration);
        shows.push({
          id: seedId(`${room.id}:${start.getTime()}`),
          cinema_id: room.cinemaId,
          room_id: room.id,
          layout_id: room.layoutId,
          movie_id: version.movieId,
          movie_version_id: version.id,
          duration_minutes: version.duration,
          preroll_minutes: PREROLL_MINUTES,
          start_at: start,
          end_at: end,
          blocked_until: after(end, CLEANUP_MINUTES),
          status: 'published',
          published_at: now,
          sales_open_at: vietnamTime(day - DAYS, 5),
          sales_close_at: after(start, 15),
        });
      }
    }
  }
  if (!shows.length) return 0;
  const created = await trx('showtimes').insert(shows).onConflict().ignore().returning('id');
  return created.length;
}

/** `day` counts from 1970-01-01 in Vietnam, which is UTC+7 all year. */
function vietnamTime(day: number, hour: number) {
  return new Date((day * 24 + hour - 7) * 60 * MINUTE);
}

function after(time: Date, minutes: number) {
  return new Date(time.getTime() + minutes * MINUTE);
}
