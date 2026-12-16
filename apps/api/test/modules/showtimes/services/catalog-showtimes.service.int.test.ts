import { beforeEach, expect, it } from 'vitest';
import { CatalogVenuesReader } from '@/modules/cinemas';
import { CatalogFilmsReader } from '@/modules/movies';
import { isOnSale, isPublicShowtime } from '@/modules/showtimes';
import { CatalogShowtimesService } from '@/modules/showtimes/services/catalog-showtimes.service';
import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';

const { db } = useTestDb();
const MINUTE = 60_000;
const startAt = new Date('2099-01-02T18:00:00+07:00');
const salesOpenAt = new Date('2099-01-01T05:00:00+07:00');
const salesCloseAt = new Date(startAt.getTime() + 15 * MINUTE);
let showId: string;

beforeEach(async () => {
  const catalog = await createCatalogFixture(db);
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
