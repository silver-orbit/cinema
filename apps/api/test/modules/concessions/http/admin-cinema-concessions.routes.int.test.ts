import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, createTestApp } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, expect, it, vi } from 'vitest';

const { db } = useTestDb();
const app = createTestApp({ db });

let adminToken: string;

beforeEach(async () => {
  const admin = makeUserRow();
  await db('users').insert({ ...admin, role: 'admin' });
  adminToken = await adminBearer(db, admin.id);
});

it('records one creation when two identical PUTs race on a new offering', async () => {
  const cinema = makeCinemaRow();
  const concessionId = randomUUID();
  await db('cinemas').insert(cinema);
  await db('concessions').insert({ id: concessionId, code: 'DEMO', name: 'Popcorn', price: 50000 });
  const put = () =>
    Promise.resolve(
      request(app)
        .put(`/api/v1/admin/cinemas/${cinema.id}/concessions/${concessionId}`)
        .set('authorization', adminToken)
        .send({ active: true, priceOverride: 0 }),
    );

  const trx = await db.transaction();
  await trx.raw('LOCK TABLE cinema_concessions IN SHARE MODE');
  const responses = Promise.all([put(), put()]);
  try {
    // Hold the first insert until both writers are waiting in this test schema.
    await vi.waitFor(
      async () => {
        const writers = await trx('pg_catalog.pg_locks')
          .whereRaw("relation = 'cinemas'::regclass AND mode = 'RowShareLock'")
          .whereRaw('cardinality(pg_blocking_pids(pid)) > 0')
          .pluck('pid');
        expect(writers).toHaveLength(2);
      },
      { timeout: 3000, interval: 20 },
    );
  } finally {
    await trx.rollback();
  }
  expect((await responses).map((r) => r.status)).toEqual([200, 200]);
  expect(await db('cinema_concessions').select('price_override')).toEqual([{ price_override: 0 }]);
  expect(
    await db('audit_logs')
      .where({ target_key: `${cinema.id}:${concessionId}` })
      .pluck('action'),
  ).toEqual(['cinema_concession.create']);
});
