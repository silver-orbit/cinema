import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, createTestApp } from '@test/support/helpers';
import request from 'supertest';
import { beforeEach, expect, it } from 'vitest';

const { db } = useTestDb();
const app = createTestApp({ db });
const path = '/api/v1/admin/concessions';
let adminToken: string;

beforeEach(async () => {
  const admin = makeUserRow();
  await db('users').insert({ ...admin, role: 'admin' });
  adminToken = await adminBearer(db, admin.id);
});

const create = (body: object, token = adminToken) =>
  request(app).post(path).set('authorization', token).send(body);
const list = (query = '', token = adminToken) =>
  request(app)
    .get(query ? `${path}?${query}` : path)
    .set('authorization', token);

it('filters products by type and exposes the effective price and type to customers', async () => {
  const cinema = makeCinemaRow();
  await db('cinemas').insert({ ...cinema, status: 'active' });
  const drink = await create({ code: 'COLA', name: 'Cola', price: 30000, type: 'drink' }).expect(
    201,
  );
  const food = await create({ code: 'CORN', name: 'Popcorn', price: 45000, type: 'food' }).expect(
    201,
  );
  await create({ code: 'BAD', name: 'Bad', price: 1, type: 'other' }).expect(400);
  const id = String(drink.body.data.id);
  expect((await list('type=drink').expect(200)).body.data).toMatchObject([{ id, type: 'drink' }]);
  await db('cinema_concessions').insert({
    cinema_id: cinema.id,
    concession_id: id,
    price_override: 0,
  });
  await db('cinema_concessions').insert({
    cinema_id: cinema.id,
    concession_id: String(food.body.data.id),
  });
  const url = '/api/v1/catalog/cinemas/' + cinema.id + '/concessions';
  expect((await request(app).get(url).expect(200)).body.data).toHaveLength(2);
  await request(app).get(url).query({ type: 'other' }).expect(400);
  const res = await request(app).get(url).query({ type: 'drink', limit: 1 }).expect(200);
  expect(res.body.meta).toMatchObject({ total: 1 });
  expect((await request(app).get(url).query({ type: 'combo' }).expect(200)).body.data).toEqual([]);
  expect(res.body.data).toMatchObject([{ id, type: 'drink', effectivePrice: 0 }]);
});
