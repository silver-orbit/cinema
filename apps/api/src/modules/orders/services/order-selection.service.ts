import { isOnSale, ShowtimeException, type Showtime } from '@/modules/showtimes';
import type { CreateOrder, Dimension, Experience } from '@repo/contracts';
import type { Knex } from 'knex';
import type { Order } from '../model/orders.model';
import type { OrdersRepository } from '../model/orders.repository';
import { effectiveStatus } from './order.policy';
import { OrderNotFoundException, OrderException } from '../orders.errors';
import { invalidTotal } from './bill.policy';
import { findOrphanSeatViolations } from './orphan-seat.policy';
import type { OrderCatalog } from './orders.ports';

type LockedScreening = {
  show: Showtime;
  venue: { cinemaName: string; roomName: string };
  movieTitle: string;
  dimension: Dimension;
  experience: Experience;
};

export function requireSales(show: Showtime, now: Date) {
  if (!isOnSale(show, now))
    throw new OrderException('ORDER.SALES_CLOSED', 'Screening is not on sale');
}

export async function lockOrderScreening(
  selection: OrderSelectionService,
  trx: Knex.Transaction,
  orders: OrdersRepository<Knex.Transaction>,
  initial: Order,
) {
  try {
    return await selection.lockScreening(trx, initial.showtimeId);
  } catch (error) {
    if (!(error instanceof ShowtimeException) || error.code !== 'SHOWTIME.NOT_FOUND') throw error;
    // Cancellation can win while an expired bill is waiting for the screening lock.
    const latest = await orders.findOwnedState(initial.id, initial);
    if (!latest) throw new OrderNotFoundException();
    if (effectiveStatus(latest, await orders.now()) === 'expired')
      throw new OrderException('ORDER.EXPIRED', 'Order has expired');
    throw new OrderException('ORDER.SALES_CLOSED', 'Screening is no longer on sale');
  }
}

export class OrderSelectionService {
  constructor(
    private readonly catalog: OrderCatalog,
    private readonly orders: OrdersRepository,
  ) {}

  /** Read keys first, then follow catalog lock order before locking the screening and seats. */
  async lockScreening(trx: Knex.Transaction, id: string): Promise<LockedScreening> {
    const { screenings, venues, versions, films } = this.catalog;
    const initial = await screenings.findById(trx, id);
    if (initial?.status !== 'published') throw hidden();
    const venue = await venues.lockVenue(trx, initial);
    if (!venue) throw hidden();
    const ids = [initial.movieVersionId];
    const version = (await versions.lockVersions(trx, ids)).get(initial.movieVersionId);
    if (!version?.active || !version.published) throw hidden();
    const film = (await films.films(trx, ids)).get(initial.movieVersionId);
    if (!film) throw hidden();
    const show = await screenings.lockById(trx, id);
    if (
      show?.status !== 'published' ||
      show.layoutId !== initial.layoutId ||
      show.movieVersionId !== initial.movieVersionId
    )
      throw hidden();
    return {
      show,
      venue,
      movieTitle: film.movie.title,
      dimension: version.dimension,
      experience: version.experience,
    };
  }

  /** For an edit, exclude only the locked order that belongs to the caller. */
  async quote(
    trx: Knex.Transaction,
    screening: LockedScreening,
    input: Pick<CreateOrder, 'seatIds' | 'concessions'>,
    excludeOrderId?: string,
    orphanCheck?: { ownSeatIds?: readonly string[] },
  ) {
    const { show, dimension, experience } = screening;
    const seats = await this.catalog.venues.lockSeats(trx, show.layoutId, input.seatIds);
    if (seats.length !== input.seatIds.length)
      throw new OrderException('ORDER.INVALID_SEAT', 'Select active seats from this screening');
    const orders = this.orders.with(trx);
    const taken = await orders.occupiedSeats(show.id, input.seatIds, excludeOrderId);
    if (taken.length)
      throw new OrderException(
        'ORDER.SEAT_UNAVAILABLE',
        'Selected seats are no longer available',
        taken.map((resourceId) => ({ field: 'seatIds', message: 'Seat unavailable', resourceId })),
      );
    if (orphanCheck) {
      const layoutSeats = await this.catalog.venues.listLayoutSeats(trx, show.layoutId);
      const otherOccupied = await orders.activeOccupiedSeats(
        show.id,
        await orders.now(),
        excludeOrderId,
      );
      const orphans = findOrphanSeatViolations({
        seats: layoutSeats,
        otherOccupied: new Set(otherOccupied),
        ownSeatIds: orphanCheck.ownSeatIds ? new Set(orphanCheck.ownSeatIds) : undefined,
        selectedSeatIds: new Set(input.seatIds),
      });
      if (orphans.length)
        throw new OrderException(
          'ORDER.ORPHAN_SEAT',
          'Selected seats leave an isolated single seat',
          orphans.map((resourceId) => ({
            field: 'seatIds',
            message: 'Seat would be left isolated',
            resourceId,
          })),
        );
    }
    const products = await this.catalog.products.lockAvailable(
      trx,
      show.cinemaId,
      input.concessions.map((item) => item.concessionId),
    );
    const concessions = input.concessions.map(({ concessionId, quantity }) => {
      const product = products.find((item) => item.id === concessionId);
      if (!product)
        throw new OrderException(
          'ORDER.CONCESSION_UNAVAILABLE',
          'Product unavailable at this cinema',
          [{ field: 'concessions', message: 'Product unavailable', resourceId: concessionId }],
        );
      return { concessionId, quantity, concessionName: product.name, unitAmount: product.price };
    });
    const types = new Map(
      seats.map((seat) => [
        seat.seatTypeCode,
        { code: seat.seatTypeCode, maxOccupancy: seat.maxOccupancy },
      ]),
    );
    const prices = await this.catalog.pricing.quote(
      trx,
      { cinemaId: show.cinemaId, showDate: show.showDate, dimension, experience },
      [...types.values()],
    );
    const amounts = new Map(prices.map((row) => [row.seatTypeCode, row.amount]));
    return {
      concessions,
      seats: seats.map((seat) => {
        const unitAmount = amounts.get(seat.seatTypeCode);
        if (unitAmount === undefined) throw invalidTotal();
        return { ...seat, unitAmount };
      }),
    };
  }
}

function hidden() {
  return new ShowtimeException('SHOWTIME.NOT_FOUND', 'Screening not found');
}
