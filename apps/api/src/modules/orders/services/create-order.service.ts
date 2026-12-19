import type { Db } from '@repo/backend/database';
import type { CreateOrder, OrderReceipt } from '@repo/contracts';
import { OrderTotalError } from '../model/order-total';
import { fromConstraint } from '@/common/errors';
import type { Order, OrderOwner } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import { OrderException } from '../orders.errors';
import { newBookingCode, orderRequestHash } from './order-identity';
import { billDeadline, effectiveStatus } from './order.policy';
import { type OrderSelectionService, requireSales } from './order-selection.service';

function isBookingCodeCollision(error: unknown) {
  return (
    error instanceof Error &&
    'code' in error &&
    error.code === '23505' &&
    'constraint' in error &&
    error.constraint === 'orders_booking_code_key'
  );
}

function receipt(order: Order, now: Date): OrderReceipt {
  return {
    orderId: order.id,
    bookingCode: order.bookingCode,
    status: effectiveStatus(order, now),
    version: order.version,
    totalAmount: order.totalAmount,
    expiresAt: order.expiresAt.toISOString(),
  };
}

export class CreateOrderService {
  constructor(
    private readonly db: Db,
    private readonly orders: OrdersRepository,
    private readonly selection: OrderSelectionService,
  ) {}

  async create(owner: OrderOwner, key: string, input: CreateOrder): Promise<OrderReceipt> {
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
  ): Promise<OrderReceipt> {
    const requestHash = orderRequestHash(input);
    try {
      return await this.db.transaction(async (trx) => {
        await this.orders.lockRetry(trx, owner, key);
        const previous = await this.orders.findRetry(trx, owner, key);
        if (previous) {
          if (previous.requestHash !== requestHash)
            throw new OrderException(
              'ORDER.IDEMPOTENCY_CONFLICT',
              'This key was used with another request',
            );
          return receipt(previous, await this.orders.now(trx));
        }

        const screening = await this.selection.lockScreening(trx, input.showtimeId);
        const { show, venue, movieTitle } = screening;
        await this.orders.expireForShowtime(trx, show.id);
        const open = await this.orders.findOpen(trx, owner, show.id);
        if (open)
          throw new OrderException(
            'ORDER.ALREADY_OPEN',
            'Continue the existing order for this screening',
            [{ field: 'orderId', resourceId: open.id, message: 'Open order' }],
          );

        const lines = await this.selection.quote(trx, screening, input);
        const now = await this.orders.now(trx);
        requireSales(show, now);
        const expiresAt = billDeadline(now, show.salesCloseAt);
        if (!expiresAt) throw new OrderException('ORDER.SALES_CLOSED', 'Sales have closed');
        const order = await this.orders.create(trx, {
          ...owner,
          ...venue,
          ...lines,
          showtimeId: show.id,
          startAt: show.startAt,
          movieTitle,
          contactName: input.contact.name,
          contactEmail: input.contact.email,
          idempotencyKey: key,
          requestHash,
          bookingCode: newBookingCode(),
          expiresAt,
        });
        return receipt(order, now);
      });
    } catch (error) {
      if (error instanceof OrderTotalError)
        throw new OrderException(
          'ORDER.INVALID_TOTAL',
          'Order exceeds the supported payment amount',
        );
      throw (
        fromConstraint(
          error,
          {
            '23505': { order_seats_occupied_key: ['ORDER.SEAT_UNAVAILABLE', 'Seat unavailable'] },
            '23514': { orders_window_check: ['ORDER.SALES_CLOSED', 'Sales have closed'] },
          },
          OrderException,
        ) ?? error
      );
    }
  }
}
