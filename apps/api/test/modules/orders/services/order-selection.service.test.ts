import type { OrdersRepository } from '@/modules/orders/model/orders.repository';
import { OrderSelectionService } from '@/modules/orders/services/order-selection.service';
import type { OrderDetail } from '@/modules/orders/model/orders.model';
import type { OrderCatalog } from '@/modules/orders/services/orders.ports';
import type { Showtime } from '@/modules/showtimes';
import { transactionRepo } from '@test/support/fakes/transaction';
import type { Knex } from 'knex';
import { describe, expect, it, vi } from 'vitest';

const now = new Date('2026-12-20T10:00:00.000Z');

const screening = {
  show: {
    id: 'show-1',
    cinemaId: 'cinema-1',
    roomId: 'room-1',
    layoutId: 'layout-1',
    movieId: 'movie-1',
    movieVersionId: 'version-1',
    showDate: '2026-12-20',
    durationMinutes: 90,
    prerollMinutes: 0,
    startAt: new Date('2026-12-20T12:00:00.000Z'),
    endAt: new Date('2026-12-20T13:30:00.000Z'),
    blockedUntil: new Date('2026-12-20T13:45:00.000Z'),
    salesOpenAt: new Date('2026-12-19T00:00:00.000Z'),
    salesCloseAt: new Date('2026-12-20T12:00:00.000Z'),
    status: 'published',
    publishedAt: new Date('2026-12-19T00:00:00.000Z'),
    cancelledAt: null,
    cancelReason: null,
    cancelNote: null,
    createdAt: new Date('2026-12-19T00:00:00.000Z'),
    updatedAt: new Date('2026-12-19T00:00:00.000Z'),
  } as Showtime,
  venue: { cinemaName: 'Cinema', roomName: 'Room 1' },
  movieTitle: 'Movie',
  dimension: '2D' as const,
  experience: 'STANDARD' as const,
};

const layoutSeats = Array.from({ length: 5 }, (_, x) => ({
  id: `A${x + 1}`,
  x,
  y: 0,
  width: 1,
  maxOccupancy: 1,
}));

function createHarness(options: { activeOccupied: string[] }) {
  const trx = {} as Knex.Transaction;

  const venues = {
    lockVenue: vi.fn(),
    lockSeats: vi.fn(async (_trx: Knex.Transaction, layoutId: string, ids: readonly string[]) =>
      layoutSeats
        .filter((seat) => ids.includes(seat.id))
        .map((seat) => ({
          seatId: seat.id,
          layoutId,
          seatLabel: seat.id,
          seatTypeCode: 'STANDARD',
          maxOccupancy: seat.maxOccupancy,
        })),
    ),
    activeSeats: vi.fn(async () => layoutSeats),
  };

  const products = {
    lockAvailable: vi.fn(async () => []),
  };

  const pricing = {
    quote: vi.fn(async () => [{ seatTypeCode: 'STANDARD', amount: 80_000 }]),
  };

  const orders = {
    now: vi.fn(async () => now),
    occupiedSeats: vi.fn(async () => []),
    activeOccupiedSeats: vi.fn(async () => options.activeOccupied),
  };

  const catalog = {
    venues,
    products,
    pricing,
  } as unknown as OrderCatalog;

  const service = new OrderSelectionService(
    catalog,
    transactionRepo(trx, orders) as unknown as OrdersRepository,
  );

  return { trx, service, venues, orders };
}

describe('OrderSelectionService', () => {
  it('rejects a selection that leaves a single seat alone and names that seat', async () => {
    const h = createHarness({ activeOccupied: ['A1', 'A2'] });

    await expect(
      h.service.rejectOrphanSeats(h.trx, screening.show, ['A4', 'A5']),
    ).rejects.toMatchObject({
      code: 'ORDER.ORPHAN_SEAT',
      details: [{ field: 'seatIds', resourceId: 'A3' }],
    });
    expect(h.orders.activeOccupiedSeats).toHaveBeenCalledWith('show-1', now, undefined);
  });

  it('judges released and kept seats together when editing an order', async () => {
    const h = createHarness({ activeOccupied: ['A1'] });
    const order = {
      id: 'order-1',
      seats: [{ seatId: 'A2' }, { seatId: 'A3' }],
    } as OrderDetail;

    await expect(
      h.service.rejectOrphanSeats(h.trx, screening.show, ['A3', 'A4'], order),
    ).rejects.toMatchObject({
      details: [{ resourceId: 'A2' }, { resourceId: 'A5' }],
    });
    expect(h.orders.activeOccupiedSeats).toHaveBeenCalledWith('show-1', now, 'order-1');
  });

  it('reprices a bill without judging its seats again', async () => {
    const h = createHarness({ activeOccupied: ['A1', 'A2'] });
    const input = { seatIds: ['A4', 'A5'], concessions: [] };

    expect((await h.service.quote(h.trx, screening, input, 'order-1')).seats).toHaveLength(2);
    expect(h.venues.activeSeats).not.toHaveBeenCalled();
  });
});
