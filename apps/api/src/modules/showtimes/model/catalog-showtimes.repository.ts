import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import { BUSINESS_DAY_START_MINUTES, type Showtime } from './showtimes.model';

export type PublicShowtime = Pick<
  Showtime,
  | 'id'
  | 'cinemaId'
  | 'roomId'
  | 'movieId'
  | 'movieVersionId'
  | 'showDate'
  | 'startAt'
  | 'endAt'
  | 'salesOpenAt'
  | 'salesCloseAt'
  | 'status'
>;

/** Subqueries from the ports that own the catalog tables. */
export type Visible = { layoutIds: Knex.QueryBuilder; versionIds: Knex.QueryBuilder };

export type PublicShowtimeFilters = {
  movieId?: string;
  cinemaId?: string;
  showDate?: string;
  /** Business minutes, start inclusive and end exclusive. */
  fromMinute?: number;
  toMinute?: number;
};

const columns = [
  'id',
  'cinema_id as cinemaId',
  'room_id as roomId',
  'movie_id as movieId',
  'movie_version_id as movieVersionId',
  'show_date as showDate',
  'start_at as startAt',
  'end_at as endAt',
  'sales_open_at as salesOpenAt',
  'sales_close_at as salesCloseAt',
  'status',
];

const BUSINESS_MINUTE_SQL = `(EXTRACT(EPOCH FROM ((start_at AT TIME ZONE 'Asia/Ho_Chi_Minh') - interval '${BUSINESS_DAY_START_MINUTES} minutes')::time) / 60)`;

export class CatalogShowtimesRepository<T extends Db = Db> {
  constructor(private readonly db: T) {}
  with(trx: Knex.Transaction): CatalogShowtimesRepository<Knex.Transaction> {
    return new CatalogShowtimesRepository(trx);
  }

  /**
   * The SQL form of `isPublicShowtime` plus the catalog rules, all in one statement so hidden
   * screenings never reach the count. `now` is the request's clock, not the database's.
   */
  private visible(now: Date, { layoutIds, versionIds }: Visible) {
    return this.db('showtimes')
      .where('status', 'published')
      .where('sales_close_at', '>', now)
      .whereIn('layout_id', layoutIds)
      .whereIn('movie_version_id', versionIds);
  }

  async list(
    this: CatalogShowtimesRepository<Knex.Transaction>,
    filters: PublicShowtimeFilters & { page: number; limit: number },
    now: Date,
    visible: Visible,
  ): Promise<Page<PublicShowtime>> {
    const query = this.visible(now, visible);
    if (filters.movieId) query.where('movie_id', filters.movieId);
    if (filters.cinemaId) query.where('cinema_id', filters.cinemaId);
    if (filters.showDate) query.where('show_date', filters.showDate);
    if (filters.fromMinute !== undefined)
      query.whereRaw(`${BUSINESS_MINUTE_SQL} >= ?`, [filters.fromMinute]);
    if (filters.toMinute !== undefined)
      query.whereRaw(`${BUSINESS_MINUTE_SQL} < ?`, [filters.toMinute]);

    const [items, total] = await Promise.all([
      query
        .clone()
        .select<PublicShowtime[]>(columns)
        .orderBy([
          { column: 'start_at', order: 'asc' },
          { column: 'id', order: 'asc' },
        ])
        .limit(filters.limit)
        .offset((filters.page - 1) * filters.limit),
      query.clone().count<{ count: string }>({ count: '*' }).first(),
    ]);
    return { items, page: filters.page, limit: filters.limit, total: Number(total?.count ?? 0) };
  }

  find(
    this: CatalogShowtimesRepository<Knex.Transaction>,
    id: string,
    now: Date,
    visible: Visible,
  ) {
    return this.visible(now, visible).where({ id }).first<PublicShowtime | undefined>(columns);
  }

  findLayout(
    this: CatalogShowtimesRepository<Knex.Transaction>,
    id: string,
    now: Date,
    visible: Visible,
  ) {
    return this.visible(now, visible)
      .where({ id })
      .first<{ id: string; layoutId: string } | undefined>('id', 'layout_id as layoutId');
  }
}
