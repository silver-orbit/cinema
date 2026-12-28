import { OrderClaimsReader } from '@/modules/orders/model/order-claims.reader';
import type { ShowtimeBookings } from '@/modules/showtimes';
import { ShowtimesRepository } from '@/modules/showtimes/model/showtimes.repository';
import { ShowtimeCancellationService } from '@/modules/showtimes/services/showtime-cancellation.service';
import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { randomUUID } from 'node:crypto';
import { beforeEach, expect, it } from 'vitest';

const { db } = useTestDb();
const operator = {
  auth: { userId: randomUUID(), sessionId: randomUUID(), role: 'admin' as const },
  actor: { actorId: randomUUID() },
};
const audit = { record: async () => {} };
const START = new Date('2099-01-10T12:00:00Z');
let id: string;

beforeEach(async () => {
  const catalog = await createCatalogFixture(db);
  id = randomUUID();
  await db('showtimes').insert({
    ...catalog.screening,
    id,
    start_at: START,
    end_at: '2099-01-10T13:30:00Z',
    blocked_until: '2099-01-10T13:45:00Z',
    sales_open_at: '2099-01-01T00:00:00Z',
    sales_close_at: '2099-01-10T12:15:00Z',
    status: 'published',
    published_at: new Date(),
  });
});

const service = (
  options: { bookings?: ShowtimeBookings; record?: typeof audit.record; now?: Date } = {},
) =>
  new ShowtimeCancellationService(
    db,
    new ShowtimesRepository(db),
    { recordMany: options.record ?? audit.record },
    options.bookings ?? new OrderClaimsReader(),
    () => options.now ?? new Date('2099-01-10T11:59:59Z'),
  );
const status = async () => (await db('showtimes').where({ id }).first<{ status: string }>()).status;
const input = { reason: 'Power cut', note: null };

it('refuses once the screening has started, to the second', async () => {
  await expect(service({ now: START }).cancel(id, input, operator)).rejects.toMatchObject({
    code: 'SHOWTIME.ALREADY_STARTED',
  });
  expect(await status()).toBe('published');
  await service().cancel(id, input, operator);
  expect(await status()).toBe('cancelled');
});

it('refuses while the booking port reports holds or orders, under the row lock', async () => {
  const seen: string[] = [];
  const bookings = (activeHolds: number, activeOrders: number): ShowtimeBookings => ({
    claimsMany: async (trx, ids) => {
      const showtimeId = ids[0]!;
      // The screening is already locked when booking is asked.
      const locked = await trx.raw<{ rows: unknown[] }>(
        'SELECT 1 FROM showtimes WHERE id = ? FOR UPDATE NOWAIT',
        [showtimeId],
      );
      seen.push(`${locked.rows.length}`);
      return new Map([[showtimeId, { activeHolds, activeOrders }]]);
    },
  });
  for (const [holds, orders] of [
    [1, 0],
    [0, 2],
  ] as const)
    await expect(
      service({ bookings: bookings(holds, orders) }).cancel(id, input, operator),
    ).rejects.toMatchObject({ code: 'SHOWTIME.HAS_BOOKINGS' });
  expect(await status()).toBe('published');

  await service({ bookings: bookings(0, 0) }).cancel(id, input, operator);
  expect(seen).toEqual(['1', '1', '1']);
  expect(await status()).toBe('cancelled');
});

it('rolls the cancellation back when the audit log cannot be written', async () => {
  const failing = async () => {
    throw new Error('audit unavailable');
  };
  await expect(service({ record: failing }).cancel(id, input, operator)).rejects.toThrow(
    'audit unavailable',
  );
  expect(await db('showtimes').where({ id }).first()).toMatchObject({
    status: 'published',
    cancel_reason: null,
    cancelled_at: null,
  });
});

it('reads the clock again after recording the audit for presentation without changing the cancellation timestamp', async () => {
  const cancelledAt = new Date(START.getTime() - 1000);
  const afterCommit = new Date(START.getTime() + 1000);
  let now = cancelledAt;
  const service = new ShowtimeCancellationService(
    db,
    new ShowtimesRepository(db),
    {
      recordMany: async () => {
        now = afterCommit;
      },
    },
    new OrderClaimsReader(),
    () => now,
  );
  const result = await service.cancel(id, input, operator);
  expect(result.show.cancelledAt).toEqual(result.show.updatedAt);
  expect(result.show.cancelledAt!.getTime()).toBeLessThan(START.getTime());
  expect(result.now).toEqual(afterCommit);
});
