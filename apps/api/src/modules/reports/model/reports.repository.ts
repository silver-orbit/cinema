import { toOffset } from '@/common/requests';
import { databaseNow } from '@/db/clock';
import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import type {
  CinemaReportRow,
  ConcessionReportItem,
  ConcessionReportParams,
  DailyReportRow,
  MovieReportParams,
  MovieReportRow,
  MovieReportSort,
  ReportFilter,
  ReportTimeSlot,
  TimeSlotReportRow,
} from './reports.model';

const ACTIVE_OR_REVENUE_HAVING =
  'count(*) FILTER (WHERE sr.is_published) > 0 OR coalesce(sum(sr.paid_orders + sr.cancelled_orders), 0) > 0';

const MOVIE_SORT_ORDER_BY: Record<MovieReportSort, string> = {
  revenue: 'mr.revenue DESC, mr.movie_title ASC, mr.movie_id ASC',
  ticketsSold: 'mr.tickets_sold DESC, mr.movie_title ASC, mr.movie_id ASC',
  occupancyRate: 'mr.occupancy_rate DESC NULLS LAST, mr.movie_title ASC, mr.movie_id ASC',
};

const VIETNAM_START_TIME_SQL = `(sr.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::time`;

const TIME_SLOT_CASE_SQL = `CASE
  WHEN ${VIETNAM_START_TIME_SQL} >= TIME '05:00' AND ${VIETNAM_START_TIME_SQL} < TIME '12:00' THEN 'morning'
  WHEN ${VIETNAM_START_TIME_SQL} >= TIME '12:00' AND ${VIETNAM_START_TIME_SQL} < TIME '17:00' THEN 'afternoon'
  WHEN ${VIETNAM_START_TIME_SQL} >= TIME '17:00' AND ${VIETNAM_START_TIME_SQL} < TIME '21:00' THEN 'evening'
  ELSE 'night'
END`;

type RawDailyReportRow = {
  showDate: string;
  showtimeCount: string | number;
  revenue: string | number;
  ticketRevenue: string | number;
  concessionRevenue: string | number;
  retainedRevenue: string | number;
  ticketsSold: string | number;
  seatsSold: string | number;
  capacity: string | number;
  paidOrders: string | number;
  cancelledOrders: string | number;
};

type RawCinemaReportRow = {
  cinemaId: string;
  cinemaName: string;
  showtimeCount: string | number;
  revenue: string | number;
  ticketsSold: string | number;
  seatsSold: string | number;
  capacity: string | number;
};

type RawMovieReportRow = {
  movieId: string;
  movieTitle: string;
  posterUrl: string | null;
  showtimeCount: string | number;
  revenue: string | number;
  ticketsSold: string | number;
  seatsSold: string | number;
  capacity: string | number;
};

type RawTimeSlotReportRow = {
  weekday: string | number;
  slot: ReportTimeSlot;
  showtimeCount: string | number;
  ticketsSold: string | number;
  seatsSold: string | number;
  capacity: string | number;
};

type RawConcessionReportRow = {
  concessionId: string;
  name: string;
  quantity: string | number;
  revenue: string | number;
};

function toDailyReportRow(row: RawDailyReportRow): DailyReportRow {
  return {
    showDate: row.showDate,
    showtimeCount: Number(row.showtimeCount),
    revenue: Number(row.revenue),
    ticketRevenue: Number(row.ticketRevenue),
    concessionRevenue: Number(row.concessionRevenue),
    retainedRevenue: Number(row.retainedRevenue),
    ticketsSold: Number(row.ticketsSold),
    seatsSold: Number(row.seatsSold),
    capacity: Number(row.capacity),
    paidOrders: Number(row.paidOrders),
    cancelledOrders: Number(row.cancelledOrders),
  };
}

function toCinemaReportRow(row: RawCinemaReportRow): CinemaReportRow {
  return {
    cinemaId: row.cinemaId,
    cinemaName: row.cinemaName,
    showtimeCount: Number(row.showtimeCount),
    revenue: Number(row.revenue),
    ticketsSold: Number(row.ticketsSold),
    seatsSold: Number(row.seatsSold),
    capacity: Number(row.capacity),
  };
}

function toMovieReportRow(row: RawMovieReportRow): MovieReportRow {
  return {
    movieId: row.movieId,
    movieTitle: row.movieTitle,
    posterUrl: row.posterUrl,
    showtimeCount: Number(row.showtimeCount),
    revenue: Number(row.revenue),
    ticketsSold: Number(row.ticketsSold),
    seatsSold: Number(row.seatsSold),
    capacity: Number(row.capacity),
  };
}

function toTimeSlotReportRow(row: RawTimeSlotReportRow): TimeSlotReportRow {
  return {
    weekday: Number(row.weekday),
    slot: row.slot,
    showtimeCount: Number(row.showtimeCount),
    ticketsSold: Number(row.ticketsSold),
    seatsSold: Number(row.seatsSold),
    capacity: Number(row.capacity),
  };
}

function toConcessionReportItem(row: RawConcessionReportRow): ConcessionReportItem {
  return {
    concessionId: row.concessionId,
    name: row.name,
    quantity: Number(row.quantity),
    revenue: Number(row.revenue),
  };
}

/** Seat, concession and refund lines are summed per order before joining, so revenue never multiplies. */
export class ReportsRepository<T extends Db = Db> {
  constructor(private readonly db: T) {}

  with(trx: Knex.Transaction): ReportsRepository<Knex.Transaction> {
    return new ReportsRepository(trx);
  }

  now() {
    return databaseNow(this.db);
  }

  async cinemaExists(cinemaId: string): Promise<boolean> {
    return Boolean(await this.db('cinemas').where({ id: cinemaId }).first('id'));
  }

  /** One row per screening in `showtime_rollups`, for every report to group its own way. */
  showtimeRollups(filter: ReportFilter): Knex.QueryBuilder {
    return this.withShowtimeRollups(filter).from('showtime_rollups as sr');
  }

  private withShowtimeRollups(filter: ReportFilter): Knex.QueryBuilder {
    const filteredShowtimes = this.db('showtimes as s')
      .whereBetween('s.show_date', [filter.from, filter.to])
      .whereIn('s.status', ['published', 'cancelled'])
      .select(
        's.id',
        's.cinema_id',
        's.movie_id',
        's.layout_id',
        's.show_date',
        's.start_at',
        's.status',
      );
    if (filter.cinemaId) filteredShowtimes.where('s.cinema_id', filter.cinemaId);
    if (filter.movieId) filteredShowtimes.where('s.movie_id', filter.movieId);

    const publishedLayouts = this.db('filtered_showtimes')
      .where('status', 'published')
      .distinct('layout_id');

    const layoutCapacities = this.db
      .from(publishedLayouts.as('fl'))
      .leftJoin('seats as seat', (join) =>
        join.on('seat.layout_id', 'fl.layout_id').andOnVal('seat.status', 'active'),
      )
      .leftJoin('seat_types as st', 'st.code', 'seat.seat_type_code')
      .groupBy('fl.layout_id')
      .select(
        'fl.layout_id',
        this.db.raw('coalesce(sum(st.max_occupancy), 0)::bigint as capacity'),
      );

    const matchingOrders = this.db('orders as o')
      .join('filtered_showtimes as fs', 'fs.id', 'o.showtime_id')
      .where((qb) =>
        qb
          .where('o.status', 'paid')
          .orWhere((cancelled) =>
            cancelled.where('o.status', 'cancelled').whereNotNull('o.paid_at'),
          ),
      )
      .select('o.id', 'o.showtime_id', 'o.status', 'o.total_amount');

    const orderSeatTotals = this.db('order_seats as os')
      .join('matching_orders as mo', (join) =>
        join.on('mo.id', 'os.order_id').andOnVal('mo.status', 'paid'),
      )
      .groupBy('os.order_id')
      .select(
        'os.order_id',
        this.db.raw('count(*)::bigint as tickets_sold'),
        this.db.raw('coalesce(sum(os.max_occupancy), 0)::bigint as seats_sold'),
        this.db.raw('coalesce(sum(os.unit_amount), 0)::bigint as ticket_revenue'),
      );

    const orderConcessionTotals = this.db('order_concessions as oc')
      .join('matching_orders as mo', (join) =>
        join.on('mo.id', 'oc.order_id').andOnVal('mo.status', 'paid'),
      )
      .groupBy('oc.order_id')
      .select(
        'oc.order_id',
        this.db.raw(
          'coalesce(sum(oc.quantity::bigint * oc.unit_amount::bigint), 0)::bigint as concession_revenue',
        ),
      );

    const cancellationRefunds = this.db('refunds as r')
      .join('matching_orders as mo', (join) =>
        join.on('mo.id', 'r.order_id').andOnVal('mo.status', 'cancelled'),
      )
      .where('r.source', 'cancellation')
      .groupBy('r.order_id')
      .select('r.order_id', this.db.raw('coalesce(sum(r.amount), 0)::bigint as refund_amount'));

    const orderRollups = this.db('matching_orders as mo')
      .leftJoin('order_seat_totals as ost', 'ost.order_id', 'mo.id')
      .leftJoin('order_concession_totals as oct', 'oct.order_id', 'mo.id')
      .leftJoin('cancellation_refunds as cr', 'cr.order_id', 'mo.id')
      .groupBy('mo.showtime_id')
      .select(
        'mo.showtime_id',
        this.db.raw('coalesce(sum(ost.ticket_revenue), 0)::bigint as ticket_revenue'),
        this.db.raw('coalesce(sum(oct.concession_revenue), 0)::bigint as concession_revenue'),
        this.db.raw(
          `coalesce(sum(CASE WHEN mo.status = 'cancelled' THEN greatest(mo.total_amount::bigint - coalesce(cr.refund_amount, 0), 0) ELSE 0 END), 0)::bigint as retained_revenue`,
        ),
        this.db.raw('coalesce(sum(ost.tickets_sold), 0)::bigint as tickets_sold'),
        this.db.raw('coalesce(sum(ost.seats_sold), 0)::bigint as seats_sold'),
        this.db.raw(`(count(*) FILTER (WHERE mo.status = 'paid'))::bigint as paid_orders`),
        this.db.raw(
          `(count(*) FILTER (WHERE mo.status = 'cancelled'))::bigint as cancelled_orders`,
        ),
      );

    const showtimeRollups = this.db('filtered_showtimes as fs')
      .leftJoin('layout_capacities as lc', 'lc.layout_id', 'fs.layout_id')
      .leftJoin('order_rollups as orr', 'orr.showtime_id', 'fs.id')
      .select(
        'fs.id as showtime_id',
        'fs.cinema_id',
        'fs.movie_id',
        'fs.show_date',
        'fs.start_at',
        this.db.raw(`(fs.status = 'published') as is_published`),
        this.db.raw(
          `CASE WHEN fs.status = 'published' THEN coalesce(lc.capacity, 0) ELSE 0::bigint END as capacity`,
        ),
        this.db.raw('coalesce(orr.ticket_revenue, 0)::bigint as ticket_revenue'),
        this.db.raw('coalesce(orr.concession_revenue, 0)::bigint as concession_revenue'),
        this.db.raw('coalesce(orr.retained_revenue, 0)::bigint as retained_revenue'),
        this.db.raw(
          '(coalesce(orr.ticket_revenue, 0) + coalesce(orr.concession_revenue, 0) + coalesce(orr.retained_revenue, 0))::bigint as revenue',
        ),
        this.db.raw('coalesce(orr.tickets_sold, 0)::bigint as tickets_sold'),
        this.db.raw('coalesce(orr.seats_sold, 0)::bigint as seats_sold'),
        this.db.raw('coalesce(orr.paid_orders, 0)::bigint as paid_orders'),
        this.db.raw('coalesce(orr.cancelled_orders, 0)::bigint as cancelled_orders'),
      );

    return this.db
      .with('filtered_showtimes', filteredShowtimes)
      .with('layout_capacities', layoutCapacities)
      .with('matching_orders', matchingOrders)
      .with('order_seat_totals', orderSeatTotals)
      .with('order_concession_totals', orderConcessionTotals)
      .with('cancellation_refunds', cancellationRefunds)
      .with('order_rollups', orderRollups)
      .with('showtime_rollups', showtimeRollups);
  }

  async aggregateByDay(filter: ReportFilter): Promise<DailyReportRow[]> {
    const rows = await this.showtimeRollups(filter)
      .groupBy('sr.show_date')
      .havingRaw(ACTIVE_OR_REVENUE_HAVING)
      .orderBy('sr.show_date', 'asc')
      .select<RawDailyReportRow[]>(
        'sr.show_date as showDate',
        this.db.raw('(count(*) FILTER (WHERE sr.is_published))::bigint as "showtimeCount"'),
        this.db.raw('coalesce(sum(sr.revenue), 0)::bigint as revenue'),
        this.db.raw('coalesce(sum(sr.ticket_revenue), 0)::bigint as "ticketRevenue"'),
        this.db.raw('coalesce(sum(sr.concession_revenue), 0)::bigint as "concessionRevenue"'),
        this.db.raw('coalesce(sum(sr.retained_revenue), 0)::bigint as "retainedRevenue"'),
        this.db.raw('coalesce(sum(sr.tickets_sold), 0)::bigint as "ticketsSold"'),
        this.db.raw('coalesce(sum(sr.seats_sold), 0)::bigint as "seatsSold"'),
        this.db.raw('coalesce(sum(sr.capacity), 0)::bigint as capacity'),
        this.db.raw('coalesce(sum(sr.paid_orders), 0)::bigint as "paidOrders"'),
        this.db.raw('coalesce(sum(sr.cancelled_orders), 0)::bigint as "cancelledOrders"'),
      );
    return rows.map(toDailyReportRow);
  }

  async aggregateByCinema(filter: ReportFilter): Promise<CinemaReportRow[]> {
    const rows = await this.showtimeRollups(filter)
      .join('cinemas as c', 'c.id', 'sr.cinema_id')
      .groupBy('c.id', 'c.name')
      .havingRaw(ACTIVE_OR_REVENUE_HAVING)
      .orderByRaw('coalesce(sum(sr.revenue), 0) DESC, c.name ASC, c.id ASC')
      .select<RawCinemaReportRow[]>(
        'c.id as cinemaId',
        'c.name as cinemaName',
        this.db.raw('(count(*) FILTER (WHERE sr.is_published))::bigint as "showtimeCount"'),
        this.db.raw('coalesce(sum(sr.revenue), 0)::bigint as revenue'),
        this.db.raw('coalesce(sum(sr.tickets_sold), 0)::bigint as "ticketsSold"'),
        this.db.raw('coalesce(sum(sr.seats_sold), 0)::bigint as "seatsSold"'),
        this.db.raw('coalesce(sum(sr.capacity), 0)::bigint as capacity'),
      );
    return rows.map(toCinemaReportRow);
  }

  async listByMovie(params: MovieReportParams): Promise<Page<MovieReportRow>> {
    const movieRollups = this.db('showtime_rollups as sr')
      .join('movies as m', 'm.id', 'sr.movie_id')
      .groupBy('m.id', 'm.title', 'm.poster_url')
      .havingRaw(ACTIVE_OR_REVENUE_HAVING)
      .select(
        'm.id as movie_id',
        'm.title as movie_title',
        'm.poster_url as poster_url',
        this.db.raw('(count(*) FILTER (WHERE sr.is_published))::bigint as showtime_count'),
        this.db.raw('coalesce(sum(sr.revenue), 0)::bigint as revenue'),
        this.db.raw('coalesce(sum(sr.tickets_sold), 0)::bigint as tickets_sold'),
        this.db.raw('coalesce(sum(sr.seats_sold), 0)::bigint as seats_sold'),
        this.db.raw('coalesce(sum(sr.capacity), 0)::bigint as capacity'),
        this.db.raw(
          `CASE
            WHEN coalesce(sum(sr.capacity), 0) <= 0 THEN NULL
            WHEN coalesce(sum(sr.seats_sold), 0) >= coalesce(sum(sr.capacity), 0) THEN 1::numeric
            ELSE round(coalesce(sum(sr.seats_sold), 0)::numeric / coalesce(sum(sr.capacity), 0)::numeric, 4)
          END as occupancy_rate`,
        ),
      );

    const { limit, offset } = toOffset(params);
    const orderBy = MOVIE_SORT_ORDER_BY[params.sort];

    const [rows, totalRow] = await Promise.all([
      this.withShowtimeRollups(params)
        .with('movie_rollups', movieRollups)
        .from('movie_rollups as mr')
        .orderByRaw(orderBy)
        .limit(limit)
        .offset(offset)
        .select<RawMovieReportRow[]>(
          'mr.movie_id as movieId',
          'mr.movie_title as movieTitle',
          'mr.poster_url as posterUrl',
          'mr.showtime_count as showtimeCount',
          'mr.revenue',
          'mr.tickets_sold as ticketsSold',
          'mr.seats_sold as seatsSold',
          'mr.capacity',
        ),
      this.withShowtimeRollups(params)
        .with('movie_rollups', movieRollups)
        .from('movie_rollups')
        .count<{ count: string }>({ count: '*' })
        .first(),
    ]);

    return {
      items: rows.map(toMovieReportRow),
      page: params.page,
      limit: params.limit,
      total: Number(totalRow?.count ?? 0),
    };
  }

  async aggregateByTimeSlot(filter: ReportFilter): Promise<TimeSlotReportRow[]> {
    const slottedShowtimes = this.db('showtime_rollups as sr')
      .where('sr.is_published', true)
      .select(
        this.db.raw('EXTRACT(ISODOW FROM sr.show_date)::int as weekday'),
        this.db.raw(`${TIME_SLOT_CASE_SQL} as slot`),
        'sr.tickets_sold',
        'sr.seats_sold',
        'sr.capacity',
      );

    const rows = await this.withShowtimeRollups(filter)
      .with('slotted_showtimes', slottedShowtimes)
      .from('slotted_showtimes as ss')
      .groupBy('ss.weekday', 'ss.slot')
      .orderByRaw(
        `ss.weekday ASC, CASE ss.slot
          WHEN 'morning' THEN 1
          WHEN 'afternoon' THEN 2
          WHEN 'evening' THEN 3
          ELSE 4
        END ASC`,
      )
      .select<RawTimeSlotReportRow[]>(
        'ss.weekday',
        'ss.slot',
        this.db.raw('count(*)::bigint as "showtimeCount"'),
        this.db.raw('coalesce(sum(ss.tickets_sold), 0)::bigint as "ticketsSold"'),
        this.db.raw('coalesce(sum(ss.seats_sold), 0)::bigint as "seatsSold"'),
        this.db.raw('coalesce(sum(ss.capacity), 0)::bigint as capacity'),
      );

    return rows.map(toTimeSlotReportRow);
  }

  async listTopConcessions(params: ConcessionReportParams): Promise<ConcessionReportItem[]> {
    const query = this.db('showtimes as s')
      .join('orders as o', (join) => join.on('o.showtime_id', 's.id').andOnVal('o.status', 'paid'))
      .join('order_concessions as oc', 'oc.order_id', 'o.id')
      .join('concessions as c', 'c.id', 'oc.concession_id')
      .whereBetween('s.show_date', [params.from, params.to])
      .whereIn('s.status', ['published', 'cancelled'])
      .groupBy('c.id', 'c.name')
      .orderByRaw('coalesce(sum(oc.quantity), 0) DESC, c.name ASC, c.id ASC')
      .limit(params.limit)
      .select<RawConcessionReportRow[]>(
        'c.id as concessionId',
        'c.name',
        this.db.raw('coalesce(sum(oc.quantity), 0)::bigint as quantity'),
        this.db.raw(
          'coalesce(sum(oc.quantity::bigint * oc.unit_amount::bigint), 0)::bigint as revenue',
        ),
      );

    if (params.cinemaId) query.where('s.cinema_id', params.cinemaId);
    if (params.movieId) query.where('s.movie_id', params.movieId);

    const rows = await query;
    return rows.map(toConcessionReportItem);
  }
}
