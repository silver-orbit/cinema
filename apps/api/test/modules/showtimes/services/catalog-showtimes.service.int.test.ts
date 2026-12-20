import { CatalogVenuesReader } from '@/modules/cinemas/model/catalog-venues.reader';
import { ScheduleRoomsReader } from '@/modules/cinemas/model/schedule-rooms.reader';
import { CatalogFilmsReader } from '@/modules/movies/model/catalog-films.reader';
import { ScheduleVersionsReader } from '@/modules/movies/model/schedule-versions.reader';
import { isOnSale } from '@/modules/showtimes';
import { CatalogShowtimesRepository } from '@/modules/showtimes/model/catalog-showtimes.repository';
import { ShowtimesRepository } from '@/modules/showtimes/model/showtimes.repository';
import { CatalogShowtimesService } from '@/modules/showtimes/services/catalog-showtimes.service';
import { isPublicShowtime } from '@/modules/showtimes/services/schedule.policy';
import { ShowtimePricingService } from '@/modules/showtimes/services/showtime-pricing.service';
import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { randomUUID } from 'node:crypto';
import { beforeEach, expect, it, vi } from 'vitest';

const { db } = useTestDb();
const MINUTE = 60_000;
const startAt = new Date('2099-01-02T18:00:00+07:00');
const salesOpenAt = new Date('2099-01-01T05:00:00+07:00');
const salesCloseAt = new Date(startAt.getTime() + 15 * MINUTE);
let showId: string;
let cinemaId: string;

beforeEach(async () => {
  const catalog = await createCatalogFixture(db);
  cinemaId = catalog.cinemaId;
  await db('rooms').update({ status: 'active' });
  await db('seats').insert({
    layout_id: catalog.layoutId,
    seat_type_code: 'COUPLE',
    x: 0,
    y: 0,
    row_label: 'A',
    column_number: 1,
  });
  await db('movies').update({
    status: 'published',
    duration_minutes: 90,
    release_date: '2026-01-01',
    age_rating: 'P',
    poster_url: 'https://img.example/p.jpg',
  });
  const end = new Date(startAt.getTime() + 90 * MINUTE);
  const [row] = await db('showtimes')
    .insert({
      ...catalog.screening,
      start_at: startAt,
      end_at: end,
      blocked_until: new Date(end.getTime() + 15 * MINUTE),
      sales_open_at: salesOpenAt,
      sales_close_at: salesCloseAt,
      status: 'published',
      published_at: new Date(),
    })
    .returning<{ id: string }[]>('id');
  showId = row!.id;
});

const at = (now: Date) =>
  new CatalogShowtimesService(
    new CatalogShowtimesRepository(db),
    db,
    { venues: new CatalogVenuesReader(), films: new CatalogFilmsReader() },
    () => now,
  );

it.each([
  ['just before sales open', new Date(salesOpenAt.getTime() - 1), true, false],
  ['exactly when sales open', salesOpenAt, true, true],
  ['after the start, before sales close', new Date(startAt.getTime() + MINUTE), true, true],
  ['just before sales close', new Date(salesCloseAt.getTime() - 1), true, true],
  ['exactly when sales close', salesCloseAt, false, false],
])('%s: listed=%s, on sale=%s', async (_, now, listed, onSale) => {
  const service = at(now);
  const page = await service.list({ page: 1, limit: 20 });
  expect(page.total).toBe(listed ? 1 : 0);
  if (listed) {
    expect((await service.get(showId)).item.id).toBe(showId);
    expect(isOnSale(page.items[0]!, now)).toBe(onSale);
  } else {
    await expect(service.get(showId)).rejects.toMatchObject({ code: 'SHOWTIME.NOT_FOUND' });
  }
  // The SQL filter agrees with the policy the price API uses.
  const stored = { status: 'published' as const, salesOpenAt, salesCloseAt };
  expect(isPublicShowtime(stored, now)).toBe(listed);
});

it('closes public prices at the sales deadline while keeping scoped previews available', async () => {
  let now = new Date(salesCloseAt.getTime() - 1);
  const rows = [
    {
      seatTypeCode: 'COUPLE',
      maxOccupancy: 2,
      amount: 50000,
      breakdown: { base: 50000, dimensionAmount: 0, experienceAmount: 0, weekdayAmount: 0 },
    },
  ];
  const quote = vi.fn(async () => rows);
  const prices = new ShowtimePricingService(
    db,
    new ShowtimesRepository(db),
    {
      rooms: new ScheduleRoomsReader(),
      versions: new ScheduleVersionsReader(),
      pricing: { quote },
    },
    () => now,
  );
  await expect(prices.getPublicPrices(showId)).resolves.toEqual(rows);
  now = salesCloseAt;
  await expect(prices.getPublicPrices(showId)).rejects.toMatchObject({
    code: 'SHOWTIME.NOT_FOUND',
  });
  const manager = {
    role: 'manager' as const,
    userId: 'manager',
    sessionId: 'session',
    cinemaId: randomUUID(),
  };
  await expect(prices.previewPrices(showId, manager)).rejects.toMatchObject({
    code: 'SHOWTIME.NOT_FOUND',
  });
  await expect(prices.previewPrices(showId, { ...manager, cinemaId })).resolves.toEqual(rows);
  expect(quote).toHaveBeenCalledTimes(2);
});
