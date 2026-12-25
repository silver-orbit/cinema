import type { OrdersRepository } from '@/modules/orders/model/orders.repository';
import { OrderSelectionService } from '@/modules/orders/services/order-selection.service';
import type { OrderCatalog, VenueLayoutSeat } from '@/modules/orders/services/orders.ports';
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

function rowLayout(count = 5): VenueLayoutSeat[] {
  return Array.from({ length: count }, (_, x) => ({
    id: `A${x + 1}`,
    x,
    y: 0,
    width: 1,
    maxOccupancy: 1,
    seatTypeCode: 'STANDARD',
    active: true,
  }));
}

function createHarness(options?: {
  layoutSeats?: VenueLayoutSeat[];
  occupiedSelected?: string[];
  activeOccupied?: string[];
}) {
  const trx = {} as Knex.Transaction;
  const layoutSeats = options?.layoutSeats ?? rowLayout();

  const venues = {
    lockVenue: vi.fn(),
    lockSeats: vi.fn(async (_trx: Knex.Transaction, layoutId: string, ids: readonly string[]) =>
      layoutSeats
        .filter((s) => s.active && ids.includes(s.id))
        .map((s) => ({
          seatId: s.id,
          layoutId,
          seatLabel: s.id,
          seatTypeCode: s.seatTypeCode,
          maxOccupancy: s.maxOccupancy,
        })),
    ),
    listLayoutSeats: vi.fn(async () => layoutSeats),
  };

  const products = {
    lockAvailable: vi.fn(async () => []),
  };

  const pricing = {
    quote: vi.fn(async () => [{ seatTypeCode: 'STANDARD', amount: 80_000 }]),
  };

  const orders = {
    now: vi.fn(async () => now),
    occupiedSeats: vi.fn(async () => options?.occupiedSelected ?? []),
    activeOccupiedSeats: vi.fn(async () => options?.activeOccupied ?? []),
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

  return { trx, service, venues, products, pricing, orders };
}

describe('OrderSelectionService orphan seat validation', () => {
  it('rejects a selection that leaves an isolated single seat with 422 ORDER.ORPHAN_SEAT and resourceId', async () => {
    const h = createHarness({ activeOccupied: ['A1', 'A2'] });

    await expect(
      h.service.quote(h.trx, screening, { seatIds: ['A4', 'A5'], concessions: [] }, undefined, {}),
    ).rejects.toMatchObject({
      code: 'ORDER.ORPHAN_SEAT',
      details: [{ field: 'seatIds', resourceId: 'A3' }],
    });
    expect(h.orders.activeOccupiedSeats).toHaveBeenCalledWith('show-1', now, undefined);
    expect(h.products.lockAvailable).not.toHaveBeenCalled();
    expect(h.pricing.quote).not.toHaveBeenCalled();
  });

  it('prioritizes 409 ORDER.SEAT_UNAVAILABLE over 422 ORDER.ORPHAN_SEAT when competing for the same seat', async () => {
    const h = createHarness({
      occupiedSelected: ['A4'],
      activeOccupied: ['A1', 'A2', 'A4'],
    });

    await expect(
      h.service.quote(h.trx, screening, { seatIds: ['A4', 'A5'], concessions: [] }, undefined, {}),
    ).rejects.toMatchObject({
      code: 'ORDER.SEAT_UNAVAILABLE',
      details: [{ field: 'seatIds', resourceId: 'A4' }],
    });
    expect(h.venues.listLayoutSeats).not.toHaveBeenCalled();
  });

  it('evaluates released and retained seats together when editing an order', async () => {
    const h = createHarness({ activeOccupied: ['A1'] });

    await expect(
      h.service.quote(h.trx, screening, { seatIds: ['A3', 'A4'], concessions: [] }, 'order-1', {
        ownSeatIds: ['A2', 'A3'],
      }),
    ).rejects.toMatchObject({
      code: 'ORDER.ORPHAN_SEAT',
      details: [
        { field: 'seatIds', resourceId: 'A2' },
        { field: 'seatIds', resourceId: 'A5' },
      ],
    });
    expect(h.orders.activeOccupiedSeats).toHaveBeenCalledWith('show-1', now, 'order-1');
  });

  it('skips orphan validation when orphanCheck is omitted (e.g. payment repricing)', async () => {
    const h = createHarness({ activeOccupied: ['A1', 'A2'] });

    const quoted = await h.service.quote(
      h.trx,
      screening,
      { seatIds: ['A4', 'A5'], concessions: [] },
      'order-1',
    );
    expect(quoted.seats).toHaveLength(2);
    expect(h.venues.listLayoutSeats).not.toHaveBeenCalled();
    expect(h.orders.activeOccupiedSeats).not.toHaveBeenCalled();
  });
});
