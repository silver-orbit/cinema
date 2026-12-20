import { toOffset } from '@/common/requests';
import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import type { ListShowtimesParams, Showtime } from './showtimes.model';

const columns = [
  'id',
  'cinema_id as cinemaId',
  'room_id as roomId',
  'layout_id as layoutId',
  'movie_id as movieId',
  'movie_version_id as movieVersionId',
  'start_at as startAt',
  'show_date as showDate',
  'duration_minutes as durationMinutes',
  'preroll_minutes as prerollMinutes',
  'end_at as endAt',
  'blocked_until as blockedUntil',
  'sales_open_at as salesOpenAt',
  'sales_close_at as salesCloseAt',
  'status',
  'published_at as publishedAt',
  'cancel_reason as cancelReason',
  'cancel_note as cancelNote',
  'cancelled_at as cancelledAt',
  'created_at as createdAt',
  'updated_at as updatedAt',
];
type Draft = Pick<
  Showtime,
  | 'cinemaId'
  | 'roomId'
  | 'layoutId'
  | 'movieId'
  | 'movieVersionId'
  | 'startAt'
  | 'durationMinutes'
  | 'prerollMinutes'
  | 'endAt'
  | 'blockedUntil'
  | 'salesOpenAt'
  | 'salesCloseAt'
>;

export class ShowtimesRepository<T extends Db = Db> {
  constructor(private readonly db: T) {}

  with(trx: Knex.Transaction): ShowtimesRepository<Knex.Transaction> {
    return new ShowtimesRepository(trx);
  }

  findById(this: ShowtimesRepository<Knex.Transaction>, id: string) {
    return this.db('showtimes').where({ id }).first<Showtime | undefined>(columns);
  }

  lockById(this: ShowtimesRepository<Knex.Transaction>, id: string, cinemaId?: string) {
    const query = this.db('showtimes').where({ id });
    if (cinemaId) query.where('cinema_id', cinemaId);
    return query.forUpdate().first<Showtime | undefined>(columns);
  }

  async create(this: ShowtimesRepository<Knex.Transaction>, draft: Draft) {
    const [row] = await this.db('showtimes')
      .insert(draftColumns(draft))
      .returning<Showtime[]>(columns);
    return row!;
  }

  async publish(
    this: ShowtimesRepository<Knex.Transaction>,
    id: string,
    layoutId: string,
    salesOpenAt: Date,
    now: Date,
  ) {
    const [row] = await this.db('showtimes')
      .where({ id })
      .update({
        status: 'published',
        layout_id: layoutId,
        sales_open_at: salesOpenAt,
        published_at: now,
        updated_at: now,
      })
      .returning<Showtime[]>(columns);
    return row!;
  }
  /** Only a published row; the caller has locked it and checked the time. */
  async cancel(
    this: ShowtimesRepository<Knex.Transaction>,
    id: string,
    reason: string,
    note: string | null,
    now: Date,
  ) {
    const [row] = await this.db('showtimes')
      .where({ id, status: 'published' })
      .update({
        status: 'cancelled',
        cancel_reason: reason,
        cancel_note: note,
        cancelled_at: now,
        updated_at: now,
      })
      .returning<Showtime[]>(columns);
    return row!;
  }

  async changeSalesWindow(
    this: ShowtimesRepository<Knex.Transaction>,
    id: string,
    salesOpenAt: Date | null,
    now: Date,
  ) {
    const [row] = await this.db('showtimes')
      .where({ id })
      .update({ sales_open_at: salesOpenAt, updated_at: now })
      .returning<Showtime[]>(columns);
    return row!;
  }
  /** `cinemaScope` narrows a manager to one cinema on top of the requested filters. */
  async list(
    this: ShowtimesRepository<Knex.Transaction>,
    query: ListShowtimesParams,
    cinemaScope?: string,
  ): Promise<Page<Showtime>> {
    // showtimes_cinema_date_idx and showtimes_movie_date_idx serve the date range.
    const filtered = this.db('showtimes').whereBetween('show_date', [query.from, query.to]);
    if (cinemaScope) filtered.where('cinema_id', cinemaScope);
    if (query.cinemaId) filtered.where('cinema_id', query.cinemaId);
    if (query.roomId) filtered.where('room_id', query.roomId);
    if (query.movieId) filtered.where('movie_id', query.movieId);
    if (query.status) filtered.where('status', query.status);
    const { limit, offset } = toOffset(query);
    const [items, total] = await Promise.all([
      filtered
        .clone()
        .select<Showtime[]>(columns)
        .orderBy([
          { column: 'start_at', order: 'asc' },
          { column: 'id', order: 'asc' },
        ])
        .limit(limit)
        .offset(offset),
      filtered.clone().count<{ count: string }>({ count: '*' }).first(),
    ]);
    return { items, page: query.page, limit: query.limit, total: Number(total?.count ?? 0) };
  }
  /** Rewrites every derived column of a draft; the exclusion constraint still arbitrates overlap. */
  async updateDraft(this: ShowtimesRepository<Knex.Transaction>, id: string, draft: Draft) {
    const [row] = await this.db('showtimes')
      .where({ id, status: 'draft' })
      .update({
        ...draftColumns(draft),
        updated_at: this.db.fn.now(),
      })
      .returning<Showtime[]>(columns);
    return row!;
  }

  async deleteDraft(this: ShowtimesRepository<Knex.Transaction>, id: string) {
    await this.db('showtimes').where({ id, status: 'draft' }).delete();
  }
}

function draftColumns(draft: Draft) {
  return {
    cinema_id: draft.cinemaId,
    room_id: draft.roomId,
    layout_id: draft.layoutId,
    movie_id: draft.movieId,
    movie_version_id: draft.movieVersionId,
    start_at: draft.startAt,
    duration_minutes: draft.durationMinutes,
    preroll_minutes: draft.prerollMinutes,
    end_at: draft.endAt,
    blocked_until: draft.blockedUntil,
    sales_open_at: draft.salesOpenAt,
    sales_close_at: draft.salesCloseAt,
  };
}
