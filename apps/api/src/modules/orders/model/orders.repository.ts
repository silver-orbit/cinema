import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { orderTotal } from './order-total';
import type {
  ConfirmOrderPaymentWindow,
  NewOrder,
  Order,
  OrderOwner,
  OrderDetail,
  OrderLines,
  OrderSeat,
  OrderConcession,
} from './orders.model';

const columns = [
  'id',
  'booking_code as bookingCode',
  'showtime_id as showtimeId',
  'user_id as userId',
  'guest_session_hash as guestSessionHash',
  'contact_name as contactName',
  'contact_email as contactEmail',
  'cinema_name as cinemaName',
  'room_name as roomName',
  'movie_title as movieTitle',
  'start_at as startAt',
  'status',
  'version',
  'total_amount as totalAmount',
  'idempotency_key as idempotencyKey',
  'request_hash as requestHash',
  'expires_at as expiresAt',
  'confirmed_at as confirmedAt',
  'payment_expires_at as paymentExpiresAt',
  'paid_at as paidAt',
  'cancelled_at as cancelledAt',
  'created_at as createdAt',
  'updated_at as updatedAt',
  'tickets_collected_at as ticketsCollectedAt',
  'tickets_collected_by as ticketsCollectedBy',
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

/** Reads inside the caller's transaction so the order and its lines come from one snapshot. */
async function readOwned(
  trx: Knex.Transaction,
  id: string,
  owner: OrderOwner,
): Promise<OrderDetail | undefined> {
  const order = await owned(trx, owner).where({ id }).first<Order | undefined>(columns);
  if (!order) return undefined;
  return { ...order, ...(await readLines(trx, id)) };
}

export class OrdersRepository {
  constructor(private readonly db: Db) {}

  // Serialize retries even when two requests with the same key target different screenings.
  async lockRetry(trx: Knex.Transaction, owner: OrderOwner, key: string) {
    await trx.raw(
      "SELECT pg_advisory_xact_lock(hashtext(current_schema() || ':orders:' || ?::text),hashtext(?::text))",
      [owner.userId ?? owner.guestSessionHash, key],
    );
  }

  async now(trx: Knex.Transaction) {
    const { rows } = await trx.raw<{ rows: { now: Date }[] }>('SELECT clock_timestamp() AS now');
    return rows[0]!.now;
  }

  findOpen(trx: Knex.Transaction, owner: OrderOwner, showtimeId: string) {
    return owned(trx, owner)
      .where({ showtime_id: showtimeId })
      .whereIn('status', ['pending', 'pending_payment'])
      .first<{ id: string } | undefined>('id');
  }

  occupiedSeats(
    trx: Knex.Transaction,
    showtimeId: string,
    ids: readonly string[],
    excludeOrderId?: string,
  ) {
    const query = trx('order_seats')
      .where({ showtime_id: showtimeId })
      .whereNull('released_at')
      .whereIn('seat_id', ids);
    if (excludeOrderId) query.whereNot('order_id', excludeOrderId);
    return query.orderBy('seat_id').pluck<string[]>('seat_id');
  }

  findRetry(trx: Knex.Transaction, owner: OrderOwner, key: string) {
    return owned(trx, owner).where({ idempotency_key: key }).first<Order | undefined>(columns);
  }

  findOwned(id: string, owner: OrderOwner): Promise<OrderDetail | undefined> {
    return this.db.transaction((trx) => readOwned(trx, id, owner), {
      isolationLevel: 'repeatable read',
      readOnly: true,
    });
  }

  findOwnedInTrx(
    trx: Knex.Transaction,
    id: string,
    owner: OrderOwner,
  ): Promise<OrderDetail | undefined> {
    return readOwned(trx, id, owner);
  }

  /** Lock the owned order row after locking the screening, then read its lines in the same snapshot. */
  async lockOwnedDetail(
    trx: Knex.Transaction,
    id: string,
    owner: OrderOwner,
  ): Promise<OrderDetail | undefined> {
    const order = await owned(trx, owner)
      .where({ id })
      .forUpdate()
      .first<Order | undefined>(columns);
    if (!order) return undefined;
    return { ...order, ...(await readLines(trx, id)) };
  }

  /** Transition a locked pending order to pending_payment once; caller holds the screening and order locks. */
  async confirmPending(
    trx: Knex.Transaction,
    id: string,
    owner: OrderOwner,
    version: number,
    window: ConfirmOrderPaymentWindow,
  ): Promise<Order | undefined> {
    const [order] = await owned(trx, owner)
      .where({ id, version, status: 'pending' })
      .update({
        status: 'pending_payment',
        version: trx.raw('version + 1'),
        confirmed_at: window.confirmedAt,
        payment_expires_at: window.paymentExpiresAt,
        expires_at: window.expiresAt,
        updated_at: trx.raw('clock_timestamp()'),
      })
      .returning<Order[]>(columns);
    return order;
  }

  /**
   * The bill and the database clock from one read-only snapshot, so the effective status
   * matches the lines even before cleanup has expired the order. Writes nothing.
   */
  findCheckout(
    id: string,
    owner: OrderOwner,
  ): Promise<{ order: OrderDetail; now: Date } | undefined> {
    return this.db.transaction(
      async (trx) => {
        const order = await readOwned(trx, id, owner);
        if (!order) return undefined;
        return { order, now: await this.now(trx) };
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  }

  /** Caller locks the screening and resolves prices and snapshot fields inside this transaction. */
  async create(trx: Knex.Transaction, input: NewOrder) {
    const [order] = await trx('orders')
      .insert({
        booking_code: input.bookingCode,
        showtime_id: input.showtimeId,
        user_id: input.userId,
        guest_session_hash: input.guestSessionHash,
        contact_name: input.contactName,
        contact_email: input.contactEmail,
        cinema_name: input.cinemaName,
        room_name: input.roomName,
        movie_title: input.movieTitle,
        start_at: input.startAt,
        total_amount: orderTotal(input),
        idempotency_key: input.idempotencyKey,
        request_hash: input.requestHash,
        expires_at: input.expiresAt,
        created_at: trx.raw('clock_timestamp()'),
        updated_at: trx.raw('clock_timestamp()'),
      })
      .returning<Order[]>(columns);
    if (!order) throw new Error('Order insert did not return a row');
    await trx('order_seats').insert(
      input.seats.map((seat) => ({
        order_id: order.id,
        showtime_id: input.showtimeId,
        seat_id: seat.seatId,
        layout_id: seat.layoutId,
        seat_label: seat.seatLabel,
        seat_type_code: seat.seatTypeCode,
        max_occupancy: seat.maxOccupancy,
        unit_amount: seat.unitAmount,
      })),
    );
    if (input.concessions.length)
      await trx('order_concessions').insert(
        input.concessions.map((item) => ({
          order_id: order.id,
          concession_id: item.concessionId,
          concession_name: item.concessionName,
          quantity: item.quantity,
          unit_amount: item.unitAmount,
        })),
      );
    return order;
  }

  /** Serialize edits after locking the screening. Stale tabs cannot overwrite a newer bill. */
  async lockPending(trx: Knex.Transaction, id: string, owner: OrderOwner, version: number) {
    return owned(trx, owner)
      .where({ id, version, status: 'pending' })
      .where('expires_at', '>', trx.raw('clock_timestamp()'))
      .forUpdate()
      .first<Order | undefined>(columns);
  }

  /** The caller owns the screening and order locks. A failed final guard rolls back line writes. */
  async updateBill(
    trx: Knex.Transaction,
    order: OrderDetail,
    lines: OrderLines,
    total: number,
    contact = { name: order.contactName, email: order.contactEmail },
  ) {
    const nextIds = lines.seats.map((s) => s.seatId);
    await trx('order_seats').where({ order_id: order.id }).whereNotIn('seat_id', nextIds).delete();
    await trx('order_seats')
      .insert(
        lines.seats.map((s) => ({
          order_id: order.id,
          showtime_id: order.showtimeId,
          seat_id: s.seatId,
          layout_id: s.layoutId,
          seat_label: s.seatLabel,
          seat_type_code: s.seatTypeCode,
          max_occupancy: s.maxOccupancy,
          unit_amount: s.unitAmount,
        })),
      )
      .onConflict(['order_id', 'seat_id'])
      .merge(['seat_label', 'seat_type_code', 'max_occupancy', 'unit_amount']);
    await trx('order_concessions').where({ order_id: order.id }).delete();
    if (lines.concessions.length)
      await trx('order_concessions').insert(
        lines.concessions.map((c) => ({
          order_id: order.id,
          concession_id: c.concessionId,
          concession_name: c.concessionName,
          quantity: c.quantity,
          unit_amount: c.unitAmount,
        })),
      );
    const [saved] = await this.pendingWrite(trx, order)
      .update({
        contact_name: contact.name,
        contact_email: contact.email,
        total_amount: total,
        version: order.version + 1,
        updated_at: trx.raw('clock_timestamp()'),
      })
      .returning<Order[]>(columns);
    return saved ? { ...saved, ...(await readLines(trx, order.id)) } : undefined;
  }

  private pendingWrite(trx: Knex.Transaction, order: Order) {
    return owned(trx, order)
      .where({ id: order.id, status: 'pending', version: order.version })
      .where('expires_at', '>', trx.raw('clock_timestamp()'));
  }

  async cancelPending(trx: Knex.Transaction, order: Order) {
    const changed = await this.pendingWrite(trx, order).update({
      status: 'cancelled',
      cancelled_at: trx.raw('clock_timestamp()'),
      updated_at: trx.raw('clock_timestamp()'),
      version: order.version + 1,
    });
    if (changed) await this.releaseSeats(trx, [order.id]);
    return changed;
  }

  private async releaseSeats(trx: Knex.Transaction, ids: readonly string[]) {
    await trx('order_seats')
      .whereIn('order_id', ids)
      .whereNull('released_at')
      .update({ released_at: trx.raw('clock_timestamp()') });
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
  async expireForShowtime(trx: Knex.Transaction, showtimeId: string) {
    const expired = await trx('orders')
      .where({ showtime_id: showtimeId })
      .whereIn('status', ['pending', 'pending_payment'])
      .where('expires_at', '<=', trx.raw('clock_timestamp()'))
      .update({
        status: 'expired',
        updated_at: trx.raw('clock_timestamp()'),
        version: trx.raw('version + 1'),
      })
      .returning<{ id: string }[]>('id');
    if (expired.length)
      await this.releaseSeats(
        trx,
        expired.map((row) => row.id),
      );
    return expired.length;
  }
}
