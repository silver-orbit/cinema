import request from 'supertest';
import { beforeEach, expect, it } from 'vitest';
import { useTestDb } from '@test/support/database';
import { seedPaidOrder } from '@test/support/factories/orders';
import { signInAs } from '@test/support/factories/sessions';
import { createTestApp } from '@test/support/helpers';

const INJECTION = "' OR 1=1 --";
const { db } = useTestDb();
const app = createTestApp({ db });
let authorization: string;

beforeEach(async () => {
  await seedPaidOrder(db);
  await db('movies').update({
    status: 'published',
    duration_minutes: 90,
    release_date: '2000-01-01',
    age_rating: 'T13',
    poster_url: 'https://img.example/movie.jpg',
  });
  ({ authorization } = await signInAs(db, 'admin'));
});

const list = (path: string, query = {}) =>
  request(app).get(`/api/v1${path}`).set('authorization', authorization).query(query);

const SEARCHABLE_LISTS = [
  '/catalog/movies',
  '/catalog/cinemas',
  '/admin/movies',
  '/admin/cinemas',
  '/admin/seat-types',
  '/admin/concessions',
  '/admin/orders',
  '/admin/users',
];

it.each(SEARCHABLE_LISTS)('%s treats an injected q as plain text', async (path) => {
  const everything = await list(path).expect(200);
  expect(everything.body.data).not.toHaveLength(0);

  const injected = await list(path, { q: INJECTION }).expect(200);
  expect(injected.body.data).toEqual([]);
});

it.each(SEARCHABLE_LISTS)('%s rejects an injected sort', async (path) => {
  const res = await list(path, { sort: INJECTION }).expect(400);
  expect(res.body.code).toBe('VALIDATION');
});
