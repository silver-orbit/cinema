import { databaseNow, timedWrite } from '@/db/clock';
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
export type ShowtimeDraft = Pick<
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

  now() {
    return databaseNow(this.db);
  }

  async byIds(
    this: ShowtimesRepository<Knex.Transaction>,
    ids: string[],
    scope?: string,
    lock = false,
  ) {
    const query = this.db('showtimes').whereIn('id', ids).orderBy('id');
    if (scope) query.where('cinema_id', scope);
    if (lock) query.forUpdate();
    const rows = await query.select<Showtime[]>(columns);
    return new Map(rows.map((row) => [row.id, row]));
  }

  async conflicts(
    this: ShowtimesRepository<Knex.Transaction>,
    drafts: ShowtimeDraft[],
    exceptId?: string,
  ) {
    const rooms = [...new Set(drafts.map((d) => d.roomId))];
    await this.db.raw(
      `SELECT pg_advisory_xact_lock(hashtext(current_schema() || ':schedule'), key)
         FROM (
           SELECT DISTINCT hashtext(room) AS key FROM unnest(?::text[]) room ORDER BY key
         ) locks`,
      [rooms],
    );
    const { rows } = await this.db.raw<{ rows: { idx: number; overlap: boolean }[] }>(
      `SELECT d.idx, bool_or(s.room_id = d.room_id) AS overlap
         FROM jsonb_to_recordset(?::jsonb) d(
           idx int, cinema_id uuid, room_id uuid, movie_version_id uuid,
           start_at timestamptz, blocked_until timestamptz
         )
         JOIN showtimes s ON s.cinema_id = d.cinema_id AND s.status <> 'cancelled'
           AND ((s.room_id = d.room_id AND s.start_at < d.blocked_until AND s.blocked_until > d.start_at)
             OR (s.movie_version_id = d.movie_version_id AND s.start_at = d.start_at))
        WHERE s.id IS DISTINCT FROM ?::uuid
        GROUP BY d.idx`,
      [JSON.stringify(drafts.map((d, idx) => ({ idx, ...draftColumns(d) }))), exceptId ?? null],
    );
    return new Map(rows.map((row) => [row.idx, row.overlap]));
  }

  async createMany(
    this: ShowtimesRepository<Knex.Transaction>,
    drafts: (ShowtimeDraft & { id: string })[],
  ) {
    const data = drafts.map((d) => ({ id: d.id, ...draftColumns(d) }));
    const fields = Object.keys(data[0]!);
    const result = await this.db('showtimes')
      .insert(
        this.db.raw(
          `(??) SELECT ?? FROM jsonb_populate_recordset(NULL::showtimes,?::jsonb)
            WHERE start_at > (SELECT clock_timestamp())
            ORDER BY cinema_id, movie_version_id, start_at`,
          [fields, fields, JSON.stringify(data)],
        ),
      )
      .returning<Showtime[]>(columns);
    return result;
  }

  async publishMany(
    this: ShowtimesRepository<Knex.Transaction>,
    rows: { id: string; layoutId: string; salesOpenAt: Date }[],
  ) {
    const { query, now } = timedWrite(this.db, 'showtimes');
    return query
      .with(
        'input',
        this.db.raw(
          `SELECT * FROM jsonb_to_recordset(?::jsonb) AS i("showId" uuid,"layoutId" uuid,"salesOpenAt" timestamptz)`,
          [
            JSON.stringify(
              rows.map(({ id, layoutId, salesOpenAt }) => ({ showId: id, layoutId, salesOpenAt })),
            ),
          ],
        ),
      )
      .updateFrom('input')
      .whereRaw('id = input."showId"')
      .where('start_at', '>', now)
      .where({ status: 'draft' })
      .update({
        status: 'published',
        layout_id: this.db.ref('input.layoutId'),
        sales_open_at: this.db.ref('input.salesOpenAt'),
        published_at: now,
        updated_at: now,
      })
      .returning<Showtime[]>(columns);
  }

  async cancelMany(
    this: ShowtimesRepository<Knex.Transaction>,
    ids: string[],
    reason: string,
    note: string | null,
  ) {
    const { query, now } = timedWrite(this.db, 'showtimes');
    return query
      .whereIn('id', ids)
      .where('start_at', '>', now)
      .where({ status: 'published' })
      .update({
        status: 'cancelled',
        cancel_reason: reason,
        cancel_note: note,
        cancelled_at: now,
        updated_at: now,
      })
      .returning<Showtime[]>(columns);
  }
  async changeSalesWindow(
    this: ShowtimesRepository<Knex.Transaction>,
    id: string,
    salesOpenAt: Date | null,
  ) {
    const { query, now } = timedWrite(this.db, 'showtimes');
    const [row] = await query
      .where('start_at', '>', now)
      .where({ id })
      .where((q) => q.where({ status: 'draft' }).orWhere('sales_open_at', '>', now))
      .update({ sales_open_at: salesOpenAt, updated_at: now })
      .returning<Showtime[]>(columns);
    return row;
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
  async updateDraft(this: ShowtimesRepository<Knex.Transaction>, id: string, draft: ShowtimeDraft) {
    const [row] = await this.db('showtimes')
      .where({ id, status: 'draft' })
      .update({
        ...draftColumns(draft),
        updated_at: this.db.fn.now(),
      })
      .returning<Showtime[]>(columns);
    return row!;
  }

  async deleteDrafts(this: ShowtimesRepository<Knex.Transaction>, ids: string[]) {
    return this.db('showtimes')
      .whereIn('id', ids)
      .where({ status: 'draft' })
      .delete()
      .returning<Showtime[]>(columns);
  }
}

function draftColumns(draft: ShowtimeDraft) {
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
