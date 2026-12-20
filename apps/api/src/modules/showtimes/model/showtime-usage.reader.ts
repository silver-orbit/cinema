import type {
  CinemaShowtimeUsage,
  OnSaleScreeningDate,
  RoomShowtimeUsage,
  SeatShowtimeUsage,
} from '@/modules/cinemas';
import type { MovieShowtimeUsage } from '@/modules/movies';
import type { Knex } from 'knex';
import type { ShowtimeUsage } from './showtimes.model';

const RESOURCE_COLUMNS = {
  cinema: 'cinema_id',
  room: 'room_id',
  movie: 'movie_id',
  version: 'movie_version_id',
} as const;
type ResourceColumn = (typeof RESOURCE_COLUMNS)[keyof typeof RESOURCE_COLUMNS];

type UsageRow = ShowtimeUsage & { resourceId: string };

/** A missing key means no references. Even a cancelled showtime prevents deletion. */
export class ShowtimeUsageReader
  implements CinemaShowtimeUsage, RoomShowtimeUsage, MovieShowtimeUsage, SeatShowtimeUsage
{
  byCinemaIds(trx: Knex.Transaction, ids: readonly string[]) {
    return this.byResource(trx, RESOURCE_COLUMNS.cinema, ids);
  }

  byRoomIds(trx: Knex.Transaction, ids: readonly string[]) {
    return this.byResource(trx, RESOURCE_COLUMNS.room, ids);
  }

  async scheduledVersionIds(trx: Knex.Transaction, roomId: string): Promise<string[]> {
    const rows = await trx('showtimes')
      .where('room_id', roomId)
      .whereNot('status', 'cancelled')
      .whereRaw(
        `(start_at > statement_timestamp()
        OR (status = 'published' AND end_at > statement_timestamp()))`,
      )
      .distinct<{ movie_version_id: string }[]>('movie_version_id');
    return rows.map((row) => row.movie_version_id);
  }

  byMovieIds(trx: Knex.Transaction, ids: readonly string[]) {
    return this.byResource(trx, RESOURCE_COLUMNS.movie, ids);
  }

  byVersionIds(trx: Knex.Transaction, ids: readonly string[]) {
    return this.byResource(trx, RESOURCE_COLUMNS.version, ids);
  }

  lockActiveShowtimeIdsByLayout(
    trx: Knex.Transaction,
    layoutId: string,
    now: Date,
  ): Promise<string[]> {
    return trx('showtimes')
      .where({ layout_id: layoutId })
      .whereNot('status', 'cancelled')
      .where('end_at', '>', now)
      .orderBy('id', 'asc')
      .forShare()
      .pluck<string[]>('id');
  }

  onSaleScreeningDatesByLayout(
    trx: Knex.Transaction,
    layoutId: string,
    now: Date,
  ): Promise<OnSaleScreeningDate[]> {
    return trx('showtimes')
      .where({ layout_id: layoutId, status: 'published' })
      .where('sales_close_at', '>', now)
      .distinct<OnSaleScreeningDate[]>('cinema_id as cinemaId', 'show_date as showDate');
  }

  private async byResource(trx: Knex.Transaction, column: ResourceColumn, ids: readonly string[]) {
    if (!ids.length) return new Map<string, ShowtimeUsage>();

    const rows = await trx('showtimes')
      .whereIn(column, ids)
      .groupBy(column)
      .select<UsageRow[]>(
        { resourceId: column },
        trx.raw(
          `bool_or(status = 'cancelled' OR end_at <= statement_timestamp()
          OR (status = 'draft' AND start_at <= statement_timestamp())) AS "hasHistory"`,
        ),
        trx.raw(`bool_or(status = 'published' AND start_at <= statement_timestamp()
          AND end_at > statement_timestamp()) AS "hasRunning"`),
        trx.raw(
          `bool_or(status <> 'cancelled' AND start_at > statement_timestamp()) AS "hasUpcoming"`,
        ),
      );
    return new Map(rows.map(({ resourceId, ...usage }) => [resourceId, usage]));
  }
}
