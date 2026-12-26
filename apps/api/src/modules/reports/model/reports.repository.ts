import { databaseNow } from '@/db/clock';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { DailyReportRow, ReportFilter } from './reports.model';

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

/**
 * Read-only reporting queries across `showtimes`, `orders`, `refunds` and catalog seat tables.
 * Order seat lines, concession lines and cancellation refunds are aggregated per order before
 * joining back to screenings so multi-seat, multi-concession orders never multiply revenue.
 */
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

  /**
   * Per-screening rollup CTE shared by overview (#273) and breakdown reports (#274).
   * Query `showtime_rollups` on the returned builder (`showtime_id`, `cinema_id`, `movie_id`,
   * `show_date`, `start_at`, `is_published`, `capacity`, `ticket_revenue`, `concession_revenue`,
   * `retained_revenue`, `revenue`, `tickets_sold`, `seats_sold`, `paid_orders`, `cancelled_orders`).
   */
  showtimeRollups(filter: ReportFilter): Knex.QueryBuilder {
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
      .with('showtime_rollups', showtimeRollups)
      .from('showtime_rollups as sr');
  }

  async aggregateByDay(filter: ReportFilter): Promise<DailyReportRow[]> {
    const rows = await this.showtimeRollups(filter)
      .groupBy('sr.show_date')
      .havingRaw(
        'count(*) FILTER (WHERE sr.is_published) > 0 OR coalesce(sum(sr.paid_orders + sr.cancelled_orders), 0) > 0',
      )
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
}
