import { it, expect, vi } from 'vitest';
import { OrderExpirationService, OrdersRepository } from '@/modules/orders';
import { ExpirationScreeningsReader } from '@/modules/showtimes';
import { useTestDb } from '@test/support/database';
import { createOrderFixture } from '@test/support/factories/orders';
import { testEnv } from '@test/support/helpers';
import { ConfigService } from '@/config';

const { db } = useTestDb();
const orders = new OrdersRepository(db);
const service = new OrderExpirationService(db, orders, new ExpirationScreeningsReader());
it('skips locked screenings, retries after release, and expires exactly once across workers', async () => {
  const { order } = await createOrderFixture(db);
  await db.transaction((trx) => orders.create(trx, order));
  await db('orders').update({
    created_at: db.raw("now()-interval '10 minutes'"),
    expires_at: db.raw("now()-interval '1 minute'"),
  });
  const lock = await db.transaction();
  try {
    await lock('showtimes').forUpdate().first();
    expect(await service.runBatch(50)).toMatchObject({ skipped: 1, expired: 0 });
  } finally {
    await lock.rollback();
  }
  const results = await Promise.all([service.runBatch(50), service.runBatch(50)]);
  expect(results[0].expired + results[1].expired).toBe(1);
  expect(await db('orders').first()).toMatchObject({ version: 2, status: 'expired' });
  expect(await db('order_seats').whereNull('released_at')).toHaveLength(0);
  expect(await service.runBatch(50)).toMatchObject({ candidates: 0 });
});
it('continues after a failed screening', async () => {
  const isolated = new OrderExpirationService(db, orders, new ExpirationScreeningsReader());
  const spy = vi.spyOn(orders, 'dueScreenings').mockResolvedValueOnce(['first', 'second']);
  try {
    const onFailure = vi.fn();
    const error = new Error('failed');
    vi.spyOn(isolated, 'expireScreening').mockRejectedValueOnce(error).mockResolvedValueOnce(3);
    expect(await isolated.runBatch(2, onFailure)).toMatchObject({ expired: 3, failed: 1 });
    expect(onFailure).toHaveBeenCalledExactlyOnceWith('first', error);
  } finally {
    spy.mockRestore();
  }
});
it('keeps the scheduler off in tests and validates the batch size', () => {
  expect(new ConfigService(testEnv({ JOBS_ENABLED: 'true' })).app.jobsEnabled).toBe(false);
  expect(() => testEnv({ ORDER_EXPIRATION_BATCH_SIZE: '0' })).toThrow();
});
