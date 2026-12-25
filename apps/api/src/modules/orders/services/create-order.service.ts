import { fromConstraint, isUniqueViolation } from '@/common/errors';
import type { Db } from '@repo/backend/database';
import type { CreateOrder } from '@repo/contracts';
import type { Order, OrderOwner } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import { OrderException } from '../orders.errors';
import { priceBill } from './bill.policy';
import { CANCELLATION_TIERS } from './cancellation.policy';
import { newBookingCode, orderRequestHash } from './order-identity';
import { type OrderSelectionService, requireSales } from './order-selection.service';
import { billDeadline, effectiveStatus } from './order.policy';

export class CreateOrderService {
  constructor(
    private readonly db: Db,
    private readonly orders: OrdersRepository,
    private readonly selection: OrderSelectionService,
  ) {}

  async create(owner: OrderOwner, key: string, input: CreateOrder): Promise<CreatedOrder> {
    // Retry the entire transaction on a rare collision of the public booking code.
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.createOnce(owner, key, input);
      } catch (error) {
        if (attempt >= 2 || !isBookingCodeCollision(error)) throw error;
      }
    }
  }

  private async createOnce(
    owner: OrderOwner,
    key: string,
    input: CreateOrder,
  ): Promise<CreatedOrder> {
    const requestHash = orderRequestHash(input);
    try {
      return await this.db.transaction(async (trx) => {
        const orders = this.orders.with(trx);
        await orders.lockRetry(owner, key);
        const previous = await orders.findRetry(owner, key);
        if (previous) {
          if (previous.requestHash !== requestHash)
            throw new OrderException(
              'ORDER.IDEMPOTENCY_CONFLICT',
              'This key was used with another request',
            );
          return createdOrder(previous, await orders.now());
        }

        const screening = await this.selection.lockScreening(trx, input.showtimeId);
        const { show, venue, movieTitle } = screening;
        const lockedAt = await orders.now();
        requireSales(show, lockedAt);
        if (!billDeadline(lockedAt, show.salesCloseAt))
          throw new OrderException('ORDER.SALES_CLOSED', 'Online booking has closed');
        await orders.expireForShowtime(show.id);
        const open = await orders.findOpen(owner, show.id);
        if (open)
          throw new OrderException(
            'ORDER.ALREADY_OPEN',
            'Continue the existing order for this screening',
            [{ field: 'orderId', resourceId: open.id, message: 'Open order' }],
          );

        const lines = await this.selection.quote(trx, screening, input);
        await this.selection.rejectOrphanSeats(trx, show, input.seatIds);
        const now = await orders.now();
        requireSales(show, now);

        const order = await orders.create({
          ...owner,
          ...venue,
          ...priceBill(lines),
          showtimeId: show.id,
          cinemaId: show.cinemaId,
          cancellationTiers: CANCELLATION_TIERS,
          startAt: show.startAt,
          movieTitle,
          contactName: input.contact.name,
          contactEmail: input.contact.email,
          idempotencyKey: key,
          requestHash,
          bookingCode: newBookingCode(),
          salesCloseAt: show.salesCloseAt,
        });
        if (!order) throw new OrderException('ORDER.SALES_CLOSED', 'Online booking has closed');
        return createdOrder(order, await orders.now());
      });
    } catch (error) {
      throw (
        fromConstraint(
          error,
          {
            '23505': { order_seats_occupied_key: ['ORDER.SEAT_UNAVAILABLE', 'Seat unavailable'] },
          },
          OrderException,
        ) ?? error
      );
    }
  }
}

function createdOrder(order: Order, now: Date) {
  const { id, bookingCode, version, totalAmount, expiresAt } = order;
  return { id, bookingCode, version, totalAmount, expiresAt, status: effectiveStatus(order, now) };
}
export type CreatedOrder = ReturnType<typeof createdOrder>;

function isBookingCodeCollision(error: unknown) {
  return (
    error instanceof Error &&
    isUniqueViolation(error) &&
    'constraint' in error &&
    error.constraint === 'orders_booking_code_key'
  );
}
