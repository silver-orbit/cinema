import { toOrderBy } from '@/common/requests';
import { foldText, foldTextSql } from '@/common/search-text';
import { databaseNow, timedWrite } from '@/db/clock';
import {
  BILL_HOLD_MINUTES,
  orderCreationDeadline,
  PAYMENT_WINDOW_MINUTES,
} from '@/common/booking-time';
import { holdAfterCheckoutMinutes, TIMING_POLICY } from './order-deadlines';
import type { Db } from '@repo/backend/database';
import type { OrderStatus } from '@repo/contracts';
import type { Knex } from 'knex';
import type {
  CinemaScope,
  HistoryScope,
  LineCounts,
  NewOrder,
  Order,
  OrderConcession,
  OrderDetail,
  OrderLines,
  OrderListFilter,
  OrderOwner,
  OrderSeat,
  PricedBill,
} from './orders.model';

const columns = [
  'id',
  'booking_code as bookingCode',
  'showtime_id as showtimeId',
  'cinema_id as cinemaId',
  'user_id as userId',
  'guest_session_hash as guestSessionHash',
  'contact_name as contactName',
  'contact_email as contactEmail',
  'cinema_name as cinemaName',
  'room_name as roomName',
  'movie_title as movieTitle',
  'start_at as startAt',
  'status',
  'timing_policy as timingPolicy',
  'version',
  'total_amount as totalAmount',
  'cancellation_tiers as cancellationTiers',
  'idempotency_key as idempotencyKey',
  'request_hash as requestHash',
  'expires_at as expiresAt',
  'confirmed_at as confirmedAt',
  'payment_expires_at as paymentExpiresAt',
  'paid_at as paidAt',
  'cancelled_at as cancelledAt',
  'created_at as createdAt',
  'updated_at as updatedAt',
  'concessions_collected_at as concessionsCollectedAt',
  'concessions_collected_by as concessionsCollectedBy',
];

function owned(db: Db, owner: OrderOwner) {
  return db('orders').where({ user_id: owner.userId, guest_session_hash: owner.guestSessionHash });
}

async function readLines(trx: Knex.Transaction, id: string): Promise<OrderLines> {
  const seats = await trx('order_seats')
    .where({ order_id: id })
    .orderBy('seat_label')
    .select<OrderSeat[]>(
      'seat_id as seatId',
      'layout_id as layoutId',
      'seat_label as seatLabel',
      'seat_type_code as seatTypeCode',
      'max_occupancy as maxOccupancy',
      'unit_amount as unitAmount',
    );
  const concessions = await trx('order_concessions')
    .where({ order_id: id })
    .orderBy('concession_id')
    .select<OrderConcession[]>(
      'concession_id as concessionId',
      'concession_name as concessionName',
      'quantity',
      'unit_amount as unitAmount',
    );
  return { seats, concessions };
}

/** A customer sees orders placed while signed in; a verified guest email sees only guest orders. */
function inScope(db: Db, scope: HistoryScope) {
  if ('userId' in scope) return db('orders').where({ user_id: scope.userId });
  const query = db('orders')
    .whereNotNull('guest_session_hash')
    .where({ contact_email: scope.guestEmail });
  if (scope.bookingCode) query.where({ booking_code: scope.bookingCode });
  return query;
}

/** SQL twin of `effectiveStatus`: an open order past its deadline is expired before cleanup. */
function whereEffectiveStatus(query: Knex.QueryBuilder, status: OrderStatus, now: Date) {
  if (status === 'pending' || status === 'pending_payment')
    return query.where({ status }).where('expires_at', '>', now);
  if (status !== 'expired') return query.where({ status });
  return query.where((either) =>
    either
      .where({ status })
      .orWhere((stale) =>
        stale.whereIn('status', ['pending', 'pending_payment']).where('expires_at', '<=', now),
      ),
  );
}

/** Reads inside the caller's transaction so the order and its lines come from one snapshot. */
async function readDetail(
  trx: Knex.Transaction,
  query: Knex.QueryBuilder,
): Promise<OrderDetail | undefined> {
  const order = await query.first<Order | undefined>(columns);
  if (!order) return undefined;
  return { ...order, ...(await readLines(trx, order.id)) };
}

export class OrdersRepository<T extends Db = Db> {
  constructor(private readonly db: T) {}

  with(trx: Knex.Transaction) {
    return new OrdersRepository(trx);
  }

  screeningOf(this: OrdersRepository<Knex.Transaction>, id: string) {
    return this.db('orders').where({ id }).first<{ id: string }>('showtime_id as id');
  }

  lockForPayment(this: OrdersRepository<Knex.Transaction>, id: string) {
    return this.db('orders').where({ id }).forUpdate().first<Order>(columns);
  }

  lockSeatClaims(this: OrdersRepository<Knex.Transaction>, id: string) {
    return this.db('order_seats')
      .where({ order_id: id })
      .orderBy('seat_id')
      .forUpdate()
      .select<{ seatId: string; releasedAt: Date | null }[]>(
        'seat_id as seatId',
        'released_at as releasedAt',
      );
  }

  /** The caller decided under lock to accept the money. False when the hold ended meanwhile. */
  async markPaid(this: OrdersRepository<Knex.Transaction>, id: string, occurredAt: string) {
    const { query, now } = timedWrite(this.db, 'orders');
    const updated = await query
      .where({ id, status: 'pending_payment' })
      .where('expires_at', '>', now)
      .update({
        status: 'paid',
        // The provider clock may be off; payment_events keeps the time it reported.
        paid_at: this.db.raw('least(greatest(?::timestamptz, confirmed_at), ?)', [occurredAt, now]),
        version: this.db.raw('version+1'),
        updated_at: now,
      });
    return updated > 0;
  }

  async hasReleasedSeats(this: OrdersRepository<Knex.Transaction>, id: string) {
    return Boolean(
      await this.db('order_seats')
        .where({ order_id: id })
        .whereNotNull('released_at')
        .first('seat_id'),
    );
  }

  async paidSnapshot(trx: Knex.Transaction, id: string) {
    return readDetail(trx, trx('orders').where({ id, status: 'paid' }));
  }

  // Serialize retries even when two requests with the same key target different screenings.
  async lockRetry(this: OrdersRepository<Knex.Transaction>, owner: OrderOwner, key: string) {
    await this.db.raw(
      "SELECT pg_advisory_xact_lock(hashtext(current_schema() || ':orders:' || ?::text),hashtext(?::text))",
      [owner.userId ?? owner.guestSessionHash, key],
    );
  }

  now(this: OrdersRepository<Knex.Transaction>) {
    return databaseNow(this.db);
  }

  findOwnedState(this: OrdersRepository<Knex.Transaction>, id: string, owner: OrderOwner) {
    return owned(this.db, owner).where({ id }).first<Order | undefined>(columns);
  }

  findOpen(this: OrdersRepository<Knex.Transaction>, owner: OrderOwner, showtimeId: string) {
    return owned(this.db, owner)
      .where({ showtime_id: showtimeId })
      .whereIn('status', ['pending', 'pending_payment'])
      .first<{ id: string } | undefined>('id');
  }

  occupiedSeats(
    this: OrdersRepository<Knex.Transaction>,
    showtimeId: string,
    ids: readonly string[],
    excludeOrderId?: string,
  ) {
    const query = this.db('order_seats')
      .where({ showtime_id: showtimeId })
      .whereNull('released_at')
      .whereIn('seat_id', ids);
    if (excludeOrderId) query.whereNot('order_id', excludeOrderId);
    return query.orderBy('seat_id').pluck<string[]>('seat_id');
  }

  /**
   * All seat IDs currently occupied on a screening as of DB `now` (sold tickets and
   * unexpired holds), excluding `excludeOrderId` when editing an existing order.
   */
  activeOccupiedSeats(
    this: OrdersRepository<Knex.Transaction>,
    showtimeId: string,
    now: Date,
    excludeOrderId?: string,
  ) {
    const query = this.db('order_seats as os')
      .join('orders as o', 'o.id', 'os.order_id')
      .where('os.showtime_id', showtimeId)
      .where('o.showtime_id', showtimeId)
      .whereNull('os.released_at')
      .where((claim) =>
        claim
          .where('o.status', 'paid')
          .orWhere((open) =>
            open
              .whereIn('o.status', ['pending', 'pending_payment'])
              .where('o.expires_at', '>', now),
          ),
      );
    if (excludeOrderId) query.whereNot('os.order_id', excludeOrderId);
    return query.orderBy('os.seat_id').pluck<string[]>('os.seat_id');
  }

  findRetry(this: OrdersRepository<Knex.Transaction>, owner: OrderOwner, key: string) {
    return owned(this.db, owner).where({ idempotency_key: key }).first<Order | undefined>(columns);
  }

  findOwned(
    this: OrdersRepository<Knex.Transaction>,
    id: string,
    owner: OrderOwner,
  ): Promise<OrderDetail | undefined> {
    return readDetail(this.db, owned(this.db, owner).where({ id }));
  }

  /** Newest first; `id` breaks ties so pages never repeat or skip an order. */
  async listInScope(
    this: OrdersRepository<Knex.Transaction>,
    scope: HistoryScope,
    page: { limit: number; offset: number },
  ) {
    const mine = inScope(this.db, scope);
    const [rows, total] = await Promise.all([
      mine
        .clone()
        .orderBy([
          { column: 'created_at', order: 'desc' },
          { column: 'id', order: 'desc' },
        ])
        .limit(page.limit)
        .offset(page.offset)
        .select<Order[]>(columns),
      mine.clone().count<{ count: string }>({ count: '*' }).first(),
    ]);
    return { rows, total: Number(total?.count ?? 0) };
  }

  async findInScope(
    this: OrdersRepository<Knex.Transaction>,
    scope: HistoryScope,
    id: string,
  ): Promise<OrderDetail | undefined> {
    return readDetail(this.db, inScope(this.db, scope).where({ id }));
  }

  /** `lock` holds the order row until the transaction ends. */
  async findAtCinema(
    this: OrdersRepository<Knex.Transaction>,
    { cinemaId }: CinemaScope,
    by: { id: string } | { bookingCode: string },
    { lock = false } = {},
  ): Promise<OrderDetail | undefined> {
    const query = this.db('orders').where(
      'id' in by ? { id: by.id } : { booking_code: by.bookingCode },
    );
    if (cinemaId !== null) query.where({ cinema_id: cinemaId });
    return readDetail(this.db, lock ? query.forUpdate() : query);
  }

  /** Orders booked in a range of dates; `id` breaks ties so pages never repeat or skip an order. */
  async listAtCinema(
    this: OrdersRepository<Knex.Transaction>,
    { cinemaId }: CinemaScope,
    filter: OrderListFilter,
    now: Date,
    page: { limit: number; offset: number },
  ) {
    const query = this.db('orders')
      .whereRaw("created_at >= ?::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'", [filter.from])
      .whereRaw("created_at < (?::date + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'", [
        filter.to,
      ]);
    if (cinemaId !== null) query.where({ cinema_id: cinemaId });
    if (filter.cinemaId) query.where({ cinema_id: filter.cinemaId });
    if (filter.status) whereEffectiveStatus(query, filter.status, now);
    if (filter.q)
      query.whereRaw(
        `(strpos(booking_code, upper(?)) > 0 OR strpos(${foldTextSql('contact_name')}, ?) > 0)`,
        [filter.q, foldText(filter.q)],
      );
    const sorts = toOrderBy(filter.sort, { createdAt: 'created_at', totalAmount: 'total_amount' });
    const rows = await query
      .clone()
      .orderBy([...sorts, { column: 'id', order: 'desc' }])
      .limit(page.limit)
      .offset(page.offset)
      .select<Order[]>(columns);
    const total = await query.clone().count<{ count: string }>({ count: '*' }).first();
    return { rows, total: Number(total?.count ?? 0) };
  }

  /** Two queries for any number of orders. */
  async countLines(this: OrdersRepository<Knex.Transaction>, ids: readonly string[]) {
    const counts = new Map<string, LineCounts>(
      ids.map((id) => [id, { seatCount: 0, concessionCount: 0 }]),
    );
    if (!ids.length) return counts;
    const linesIn = (table: string) =>
      this.db(table)
        .whereIn('order_id', ids)
        .groupBy('order_id')
        .select<{ id: string; count: string }[]>(
          'order_id as id',
          this.db.raw('count(*) as count'),
        );
    for (const { id, count } of await linesIn('order_seats'))
      counts.get(id)!.seatCount = Number(count);
    for (const { id, count } of await linesIn('order_concessions'))
      counts.get(id)!.concessionCount = Number(count);
    return counts;
  }

  /** Undefined when the concessions were already handed over or the order is not paid. */
  async collectConcessions(
    this: OrdersRepository<Knex.Transaction>,
    id: string,
    staffId: string,
  ): Promise<Date | undefined> {
    const { query, now } = timedWrite(this.db, 'orders');
    const [row] = await query
      .where({ id, status: 'paid' })
      .whereNull('concessions_collected_at')
      .update({ concessions_collected_at: now, concessions_collected_by: staffId, updated_at: now })
      .returning<{ collectedAt: Date }[]>('concessions_collected_at as collectedAt');
    return row?.collectedAt;
  }

  /** Locks the order row: resends of one order run one at a time, and never beside a cancellation. */
  async lockInScope(
    this: OrdersRepository<Knex.Transaction>,
    scope: HistoryScope,
    id: string,
  ): Promise<OrderDetail | undefined> {
    return readDetail(this.db, inScope(this.db, scope).where({ id }).forUpdate());
  }

  async anyInScope(this: OrdersRepository<Knex.Transaction>, scope: HistoryScope) {
    return Boolean(await inScope(this.db, scope).first('id'));
  }

  /** Lock the owned order row after locking the screening, then read its lines in the same snapshot. */
  async lockOwnedDetail(
    this: OrdersRepository<Knex.Transaction>,
    id: string,
    owner: OrderOwner,
  ): Promise<OrderDetail | undefined> {
    return readDetail(this.db, owned(this.db, owner).where({ id }).forUpdate());
  }

  /** Transition a locked pending order to pending_payment once; caller holds the screening and order locks. */
  async confirmPending(
    this: OrdersRepository<Knex.Transaction>,
    current: Order,
    salesCloseAt: Date,
  ): Promise<Order | undefined> {
    const { query, now } = this.pendingWrite(current);
    // Legacy bills can still be confirmed with less than five minutes of sales left.
    const deadline = this.db.raw('least(? + make_interval(mins => ?), ?::timestamptz)', [
      now,
      PAYMENT_WINDOW_MINUTES,
      salesCloseAt,
    ]);
    const [order] = await query
      .where({ timing_policy: current.timingPolicy })
      .whereRaw('? < ?::timestamptz', [now, salesCloseAt])
      .update({
        status: 'pending_payment',
        version: this.db.raw('version + 1'),
        confirmed_at: now,
        payment_expires_at: deadline,
        expires_at: this.db.raw('? + make_interval(mins => ?)', [
          deadline,
          holdAfterCheckoutMinutes(current.timingPolicy),
        ]),
        updated_at: now,
      })
      .returning<Order[]>(columns);
    return order;
  }

  /** Caller locks the screening and resolves prices and snapshot fields inside this transaction. */
  async create(this: OrdersRepository<Knex.Transaction>, input: NewOrder) {
    const { query, now } = timedWrite(this.db, 'orders');
    const selection = this.db.raw(
      `
        (timing_policy, booking_code, showtime_id, cinema_id, user_id, guest_session_hash,
         contact_name, contact_email, cinema_name, room_name, movie_title, start_at,
         total_amount, cancellation_tiers, idempotency_key, request_hash,
         expires_at, created_at, updated_at)
        SELECT :policy, :bookingCode, :showtimeId, :cinemaId, :userId, :guestSessionHash,
               :contactName, :contactEmail, :cinemaName, :roomName, :movieTitle, :startAt,
               :totalAmount, :cancellationTiers, :idempotencyKey, :requestHash,
               :now + make_interval(mins => :billMinutes), :now, :now
        WHERE :now < :cutoff
      `,
      {
        ...input,
        // pg would send a plain array as a Postgres array, not as JSON.
        cancellationTiers: JSON.stringify(input.cancellationTiers),
        policy: TIMING_POLICY.STANDARD,
        now,
        billMinutes: BILL_HOLD_MINUTES,
        cutoff: orderCreationDeadline(input.salesCloseAt),
      },
    );
    const [order] = await query.insert(selection).returning<Order[]>(columns);
    if (!order) return undefined;
    await this.db('order_seats').insert(seatRows(order, input.seats));
    if (input.concessions.length)
      await this.db('order_concessions').insert(concessionRows(order, input.concessions));
    return order;
  }

  /** The caller owns the screening and order locks. A failed final guard rolls back line writes. */
  async updateBill(
    this: OrdersRepository<Knex.Transaction>,
    order: OrderDetail,
    lines: PricedBill,
    contact = { name: order.contactName, email: order.contactEmail },
  ) {
    const nextIds = lines.seats.map((s) => s.seatId);
    await this.db('order_seats')
      .where({ order_id: order.id })
      .whereNotIn('seat_id', nextIds)
      .delete();
    await this.db('order_seats')
      .insert(seatRows(order, lines.seats))
      .onConflict(['order_id', 'seat_id'])
      .merge(['seat_label', 'seat_type_code', 'max_occupancy', 'unit_amount']);
    await this.db('order_concessions').where({ order_id: order.id }).delete();
    if (lines.concessions.length)
      await this.db('order_concessions').insert(concessionRows(order, lines.concessions));
    const { query, now } = this.pendingWrite(order);
    const [saved] = await query
      .update({
        contact_name: contact.name,
        contact_email: contact.email,
        total_amount: lines.totalAmount,
        version: order.version + 1,
        updated_at: now,
      })
      .returning<Order[]>(columns);
    return saved ? { ...saved, ...(await readLines(this.db, order.id)) } : undefined;
  }

  private pendingWrite(
    this: OrdersRepository<Knex.Transaction>,
    order: OrderOwner & Pick<Order, 'id' | 'version'>,
    status: OrderStatus = 'pending',
  ) {
    const { query, now } = timedWrite(this.db, 'orders');
    query
      .where({
        id: order.id,
        status,
        version: order.version,
        user_id: order.userId,
        guest_session_hash: order.guestSessionHash,
      })
      .where('expires_at', '>', now);
    return { query, now };
  }

  /** The caller has checked under lock that the order is still unpaid. */
  async cancelUnpaid(this: OrdersRepository<Knex.Transaction>, order: Order) {
    const { query, now } = this.pendingWrite(order, order.status);
    const changed = await query.update({
      status: 'cancelled',
      cancelled_at: now,
      updated_at: now,
      version: order.version + 1,
    });
    if (changed) await this.releaseSeats([order.id]);
    return changed;
  }

  /** The caller holds the screening and order locks and has checked the cancellation policy. */
  async cancelPaid(this: OrdersRepository<Knex.Transaction>, order: Order) {
    const { query, now } = timedWrite(this.db, 'orders');
    const changed = await query
      .where({ id: order.id, status: 'paid', version: order.version })
      .update({
        status: 'cancelled',
        cancelled_at: now,
        updated_at: now,
        version: order.version + 1,
      });
    if (changed !== 1) throw new Error('Paid order changed while it was locked');
    await this.releaseSeats([order.id]);
  }

  private async releaseSeats(this: OrdersRepository<Knex.Transaction>, ids: readonly string[]) {
    await this.db('order_seats')
      .whereIn('order_id', ids)
      .whereNull('released_at')
      .update({ released_at: this.db.raw('clock_timestamp()') });
  }

  dueScreenings(limit: number) {
    return this.db('orders')
      .whereIn('status', ['pending', 'pending_payment'])
      .where('expires_at', '<=', this.db.raw('statement_timestamp()'))
      .groupBy('showtime_id')
      .orderByRaw('min(expires_at), showtime_id')
      .limit(limit)
      .pluck<string[]>('showtime_id');
  }

  /** Call under the screening lock. A payment timeout includes the reconciliation window. */
  async expireForShowtime(this: OrdersRepository<Knex.Transaction>, showtimeId: string) {
    const expired = await this.db('orders')
      .where({ showtime_id: showtimeId })
      .whereIn('status', ['pending', 'pending_payment'])
      .where('expires_at', '<=', this.db.raw('clock_timestamp()'))
      .update({
        status: 'expired',
        updated_at: this.db.raw('clock_timestamp()'),
        version: this.db.raw('version + 1'),
      })
      .returning<{ id: string }[]>('id');
    if (expired.length) await this.releaseSeats(expired.map((row) => row.id));
    return expired.length;
  }
}

function seatRows(order: Order, seats: OrderLines['seats']) {
  return seats.map((seat) => ({
    order_id: order.id,
    showtime_id: order.showtimeId,
    seat_id: seat.seatId,
    layout_id: seat.layoutId,
    seat_label: seat.seatLabel,
    seat_type_code: seat.seatTypeCode,
    max_occupancy: seat.maxOccupancy,
    unit_amount: seat.unitAmount,
  }));
}

function concessionRows(order: Order, concessions: OrderLines['concessions']) {
  return concessions.map((item) => ({
    order_id: order.id,
    concession_id: item.concessionId,
    concession_name: item.concessionName,
    quantity: item.quantity,
    unit_amount: item.unitAmount,
  }));
}
