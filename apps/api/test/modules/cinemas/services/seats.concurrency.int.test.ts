import { CatalogVenuesReader } from '@/modules/cinemas/model/catalog-venues.reader';
import { LayoutRepository } from '@/modules/cinemas/model/layout.repository';
import { OrderVenuesReader } from '@/modules/cinemas/model/order-venues.reader';
import { PriceListReferencesReader } from '@/modules/cinemas/model/price-list-references.reader';
import { ScheduleRoomsReader } from '@/modules/cinemas/model/schedule-rooms.reader';
import { SeatsRepository } from '@/modules/cinemas/model/seats.repository';
import { SeatsService } from '@/modules/cinemas/services/seats.service';
import { OrderProductsReader } from '@/modules/concessions/model/order-products.reader';
import { CatalogFilmsReader } from '@/modules/movies/model/catalog-films.reader';
import { ScheduleVersionsReader } from '@/modules/movies/model/schedule-versions.reader';
import { OrderSeatClaimsReader } from '@/modules/orders/model/order-seat-claims.reader';
import { OrdersRepository } from '@/modules/orders/model/orders.repository';
import { CreateOrderService } from '@/modules/orders/services/create-order.service';
import { guestOwner, newGuestSession } from '@/modules/orders/services/order-identity';
import { OrderSelectionService } from '@/modules/orders/services/order-selection.service';
import { PriceListsRepository } from '@/modules/pricing/model/price-lists.repository';
import { PriceListsService } from '@/modules/pricing/services/price-lists.service';
import { calculateSeatPrice } from '@/modules/pricing/services/pricing.policy';
import { SchedulePricingReader } from '@/modules/pricing/services/schedule-pricing.reader';
import { CatalogShowtimesRepository } from '@/modules/showtimes/model/catalog-showtimes.repository';
import { ShowtimeUsageReader } from '@/modules/showtimes/model/showtime-usage.reader';
import { ShowtimesRepository } from '@/modules/showtimes/model/showtimes.repository';
import { OnSaleScreeningsReader } from '@/modules/showtimes/services/on-sale-screenings.reader';
import { PublicScreeningReader } from '@/modules/showtimes/services/public-screening.reader';
import { ShowtimesService } from '@/modules/showtimes/services/showtimes.service';
import { useTestDb } from '@test/support/database';
import { createScreeningSeatGridFixture } from '@test/support/factories/seats';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';

const { db } = useTestDb();
const actor = { actorId: randomUUID() };
const admin = { userId: randomUUID(), sessionId: randomUUID(), role: 'admin' as const };
const SHOW_DATE = '2099-01-01';

const slowAudit = { record: () => new Promise<void>((resolve) => setTimeout(resolve, 250)) };

const rooms = new ScheduleRoomsReader();
const versions = new ScheduleVersionsReader();
const catalogVenues = new CatalogVenuesReader();
const catalogFilms = new CatalogFilmsReader();
const pricingReader = new SchedulePricingReader(new PriceListsRepository(db));

const seatsService = new SeatsService(
  db,
  new SeatsRepository(db),
  new LayoutRepository(db),
  new PublicScreeningReader(new CatalogShowtimesRepository(db), catalogVenues, catalogFilms),
  new ShowtimeUsageReader(),
  new OrderSeatClaimsReader(),
  pricingReader,
  slowAudit,
);

const showtimesRepo = new ShowtimesRepository(db);
const showtimesService = new ShowtimesService(db, showtimesRepo, {
  rooms,
  versions,
  pricing: pricingReader,
  labels: {
    venues: { venues: async () => new Map() },
    films: { films: async () => new Map() },
    layoutVersions: async () => new Map(),
  },
  audit: { recordMany: slowAudit.record },
});

const priceListsService = new PriceListsService(
  db,
  new PriceListsRepository(db),
  new PriceListReferencesReader(),
  new OnSaleScreeningsReader(rooms, versions),
  slowAudit,
);

const ordersRepo = new OrdersRepository(db);
const createOrderService = new CreateOrderService(
  db,
  ordersRepo,
  new OrderSelectionService(
    {
      screenings: {
        findById: (trx, id) => showtimesRepo.with(trx).findById(id),
        lockById: (trx, id) => showtimesRepo.with(trx).lockById(id),
      },
      venues: new OrderVenuesReader(),
      products: new OrderProductsReader(),
      films: catalogFilms,
      versions,
      pricing: {
        quote: async (trx, screening, seats) => {
          await new Promise((resolve) => setTimeout(resolve, 250));
          return pricingReader.quoteForOrder(trx, screening, seats);
        },
      },
    },
    ordersRepo,
  ),
);

async function seedPriceList(
  cinemaId: string | null,
  prices: Array<{ code: string; amount: number }>,
) {
  const id = randomUUID();
  await db('price_lists').insert({
    id,
    name: 'Test List',
    cinema_id: cinemaId,
    valid_from: '2098-12-01',
  });
  await db('seat_prices').insert(
    prices.map((p) => ({ price_list_id: id, seat_type_code: p.code, amount: p.amount })),
  );
  return id;
}

const outcome = (results: PromiseSettledResult<unknown>[]) =>
  results.map((r) =>
    r.status === 'fulfilled' ? 'ok' : ((r.reason as { code?: string }).code ?? String(r.reason)),
  );

describe('seats concurrency & lock synchronization (PostgreSQL)', () => {
  let fixture: Awaited<ReturnType<typeof createScreeningSeatGridFixture>>;

  beforeEach(async () => {
    fixture = await createScreeningSeatGridFixture(db);
  });

  it('hold first: PATCH deactivate waits for hold commit and fails with 409 SEAT.IN_USE', async () => {
    await seedPriceList(fixture.cinemaId, [{ code: 'STANDARD', amount: 80000 }]);
    const owner = guestOwner(newGuestSession());

    const holdPromise = createOrderService.create(owner, randomUUID(), {
      showtimeId: fixture.showtimeId,
      seatIds: [fixture.seats.singleSeatId],
      concessions: [],
      contact: { name: 'Guest', email: 'guest@example.com' },
    });

    await new Promise((resolve) => setTimeout(resolve, 60));

    const deactivatePromise = seatsService.updateStatus(
      fixture.seats.singleSeatId,
      { status: 'inactive' },
      { auth: admin, actor },
    );

    const results = await Promise.allSettled([holdPromise, deactivatePromise]);
    expect(outcome(results)).toEqual(['ok', 'SEAT.IN_USE']);

    const seat = await db('seats')
      .where({ id: fixture.seats.singleSeatId })
      .first<{ status: string }>('status');
    expect(seat?.status).toBe('active');
    expect(await db('orders')).toHaveLength(1);
  });

  it('deactivate first: hold re-reads seat status after lock and rejects with ORDER.INVALID_SEAT', async () => {
    await seedPriceList(fixture.cinemaId, [{ code: 'STANDARD', amount: 80000 }]);
    const owner = guestOwner(newGuestSession());

    const deactivatePromise = seatsService.updateStatus(
      fixture.seats.singleSeatId,
      { status: 'inactive' },
      { auth: admin, actor },
    );

    await new Promise((resolve) => setTimeout(resolve, 60));

    const holdPromise = createOrderService.create(owner, randomUUID(), {
      showtimeId: fixture.showtimeId,
      seatIds: [fixture.seats.singleSeatId],
      concessions: [],
      contact: { name: 'Guest', email: 'guest@example.com' },
    });

    const results = await Promise.allSettled([deactivatePromise, holdPromise]);
    expect(outcome(results)).toEqual(['ok', 'ORDER.INVALID_SEAT']);

    const seat = await db('seats')
      .where({ id: fixture.seats.singleSeatId })
      .first<{ status: string }>('status');
    expect(seat?.status).toBe('inactive');
    expect(await db('orders')).toHaveLength(0);
  });

  it.each(['publish first', 'activate first'])(
    'never leaves a published on-sale screening with an active seat lacking a base price (%s)',
    async (order) => {
      const tripleSeatId = randomUUID();
      await db('seats').insert({
        id: tripleSeatId,
        layout_id: fixture.newerLayoutId,
        seat_type_code: 'TRIPLE',
        x: 0,
        y: 1,
        row_label: 'B',
        column_number: 1,
        status: 'inactive',
      });
      await db('showtimes')
        .where({ id: fixture.showtimeId })
        .update({ status: 'draft', published_at: null, sales_open_at: null });
      await seedPriceList(fixture.cinemaId, [
        { code: 'STANDARD', amount: 80000 },
        { code: 'COUPLE', amount: 150000 },
      ]);

      const publish = () => showtimesService.publish(fixture.showtimeId, { auth: admin, actor });
      const activate = () =>
        seatsService.updateStatus(tripleSeatId, { status: 'active' }, { auth: admin, actor });
      const [first, second] = order === 'publish first' ? [publish, activate] : [activate, publish];

      const running = first();
      await new Promise((resolve) => setTimeout(resolve, 60));
      const results = await Promise.allSettled([running, second()]);

      expect(outcome(results).sort()).toEqual(
        order === 'publish first' ? ['SEAT.MISSING_PRICE', 'ok'] : ['SHOWTIME.MISSING_PRICE', 'ok'],
      );

      const show = await db('showtimes')
        .where({ id: fixture.showtimeId })
        .first<{ status: string }>('status');
      const triple = await db('seats')
        .where({ id: tripleSeatId })
        .first<{ status: string }>('status');
      if (show?.status === 'published' && triple?.status === 'active') {
        const lists = await new PriceListsRepository(db).findEffective(fixture.cinemaId, SHOW_DATE);
        const price = calculateSeatPrice(
          {
            cinemaId: fixture.cinemaId,
            showDate: SHOW_DATE,
            dimension: '2D',
            experience: 'STANDARD',
          },
          { code: 'TRIPLE', maxOccupancy: 3 },
          lists,
        );
        expect(price).not.toBeNull();
      }
    },
  );

  it.each(['delete first', 'activate first'])(
    'serializes seat activation with price list deletion (%s)',
    async (order) => {
      await db('seats').where({ id: fixture.seats.tripleSeatId }).update({ status: 'inactive' });
      const listId = await seedPriceList(fixture.cinemaId, [
        { code: 'STANDARD', amount: 80000 },
        { code: 'COUPLE', amount: 150000 },
        { code: 'TRIPLE', amount: 220000 },
      ]);
      // Keep STANDARD and COUPLE priced in a chain fallback so only TRIPLE is at risk.
      await seedPriceList(null, [
        { code: 'STANDARD', amount: 70000 },
        { code: 'COUPLE', amount: 140000 },
      ]);

      const remove = () => priceListsService.delete(listId, actor);
      const activate = () =>
        seatsService.updateStatus(
          fixture.seats.tripleSeatId,
          { status: 'active' },
          { auth: admin, actor },
        );
      const [first, second] = order === 'delete first' ? [remove, activate] : [activate, remove];

      const running = first();
      await new Promise((resolve) => setTimeout(resolve, 60));
      const results = await Promise.allSettled([running, second()]);

      expect(outcome(results).sort()).toEqual(
        order === 'delete first' ? ['SEAT.MISSING_PRICE', 'ok'] : ['PRICE_LIST.IN_USE', 'ok'],
      );
    },
  );
});
