import type { Db } from '@repo/backend/database';
import type { OrderStatus, OrderTickets as IssuedTickets } from '@repo/contracts';
import type { Knex } from 'knex';
import type { CounterScope, OrderDetail } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import { OrderException, OrderNotFoundException, type OrderErrorCode } from '../orders.errors';
import { collectionBlock, type CollectionBlock } from './counter.policy';
import { effectiveStatus } from './order.policy';
import type { OrderTicketsService } from './order-tickets.service';
import type { OrderScreenings, OrderStaff, OrderTickets } from './orders.ports';

export type StaffMember = { id: string; fullName: string };
export type CounterOrder = {
  order: Omit<OrderDetail, 'status'> & { status: OrderStatus };
  /** First scan of each seat's ticket. */
  checkedInAt: Map<string, Date | null>;
  concessionsCollectedBy: StaffMember | null;
  canPrintTickets: boolean;
  canCollectConcessions: boolean;
};
export type PrintableTickets = IssuedTickets & { bookingCode: string };
export type CollectedConcessions = { orderId: string; collectedAt: Date; collectedBy: StaffMember };

const REFUSALS: Record<CollectionBlock, [OrderErrorCode, string]> = {
  not_paid: ['ORDER.INVALID_STATUS', 'This order is not paid'],
  collected: ['ORDER.CONCESSIONS_COLLECTED', 'The concessions were already handed over'],
  no_concessions: ['ORDER.NO_CONCESSIONS', 'This order has no concessions'],
  outside_window: [
    'ORDER.OUTSIDE_COLLECTION_WINDOW',
    'Concessions are handed over in the last 24 hours before the screening, until it ends',
  ],
};
const refuse = (block: CollectionBlock) => new OrderException(...REFUSALS[block]);

/** The counter of a cinema: find an order, print its tickets, hand over its concessions. */
export class CounterService {
  constructor(
    private readonly db: Db,
    private readonly orders: OrdersRepository,
    private readonly screenings: OrderScreenings,
    private readonly tickets: OrderTickets,
    private readonly ticketReader: OrderTicketsService,
    private readonly staff: OrderStaff,
  ) {}

  lookup(scope: CounterScope, bookingCode: string): Promise<CounterOrder> {
    return this.read(async (trx) => {
      const repo = this.orders.with(trx);
      const order = await repo.findAtCinema(scope, { bookingCode });
      if (!order) throw new OrderNotFoundException();
      const screening = await this.screeningOf(trx, order);
      const now = await repo.now();
      const issued = await this.tickets.forOrder(trx, order.id);
      const { tickets } = await this.ticketReader.read(trx, order, issued);
      const collectedBy = order.concessionsCollectedBy;
      return {
        order: { ...order, status: effectiveStatus(order, now) },
        checkedInAt: new Map(issued.map((ticket) => [ticket.seatId, ticket.checkedInAt])),
        concessionsCollectedBy: collectedBy ? await this.member(trx, collectedBy) : null,
        canPrintTickets: tickets.some((ticket) => ticket.status === 'issued'),
        canCollectConcessions: collectionBlock(order, screening, now) === null,
      };
    });
  }

  /** Can be repeated: every copy carries the same code, which works once at the door. */
  printTickets(scope: CounterScope, id: string): Promise<PrintableTickets> {
    return this.read(async (trx) => {
      const order = await this.orders.with(trx).findAtCinema(scope, { id });
      if (!order) throw new OrderNotFoundException();
      if (order.status !== 'paid') throw refuse('not_paid');
      const issued = await this.ticketReader.read(trx, order);
      if (!issued.ticketsIssuedAt)
        throw new OrderException('ORDER.TICKETS_NOT_ISSUED', 'This order has no tickets to print');
      return { ...issued, bookingCode: order.bookingCode };
    });
  }

  /** One hand-over for the whole order; the row lock lets only one of two counters succeed. */
  collectConcessions(scope: CounterScope, id: string, staffId: string) {
    return this.db.transaction(async (trx): Promise<CollectedConcessions> => {
      const repo = this.orders.with(trx);
      const order = await repo.findAtCinema(scope, { id }, { lock: true });
      if (!order) throw new OrderNotFoundException();
      const block = collectionBlock(order, await this.screeningOf(trx, order), await repo.now());
      if (block) throw refuse(block);
      const collectedAt = await repo.collectConcessions(id, staffId);
      if (!collectedAt) throw refuse('collected');
      return { orderId: id, collectedAt, collectedBy: await this.member(trx, staffId) };
    });
  }

  private read<T>(work: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
    return this.db.transaction(work, { isolationLevel: 'repeatable read', readOnly: true });
  }

  private async screeningOf(trx: Knex.Transaction, order: OrderDetail) {
    const screening = await this.screenings.findById(trx, order.showtimeId);
    if (!screening) throw new Error('Order screening is missing');
    return screening;
  }

  private async member(trx: Knex.Transaction, id: string): Promise<StaffMember> {
    const fullName = (await this.staff.names(trx, [id])).get(id);
    if (fullName === undefined) throw new Error('Counter staff account is missing');
    return { id, fullName };
  }
}
