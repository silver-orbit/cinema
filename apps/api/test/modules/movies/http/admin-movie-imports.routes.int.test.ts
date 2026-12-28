import { TmdbClient, type TmdbMovie } from '@/modules/movies/model/tmdb.client';
import { MovieException } from '@/modules/movies/movies.errors';
import { useTestDb } from '@test/support/database';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, bearer, createTestApp } from '@test/support/helpers';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const TOKEN = 'route-test-tmdb-token';
const { db } = useTestDb();
const app = createTestApp({ db, env: { TMDB_ACCESS_TOKEN: TOKEN } });
const unconfigured = createTestApp({ db });
const admin = makeUserRow();
const search = '/api/v1/admin/movie-imports/tmdb';
let token: string;

const dune: TmdbMovie = {
  id: 438631,
  title: 'Dune',
  original_title: 'Dune',
  overview: 'Paul Atreides travels to Arrakis.',
  runtime: 155,
  release_date: '2021-09-15',
  poster_path: '/poster.jpg',
  backdrop_path: null,
  genres: [{ id: 878, name: 'Science Fiction' }],
  credits: { cast: [{ name: 'Timothée Chalamet', order: 0 }], crew: [] },
  videos: { results: [] },
};

beforeEach(async () => {
  await db('users').insert({ ...admin, role: 'admin' });
  token = await adminBearer(db, admin.id);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const get = (path: string, target = app) => request(target).get(path).set('authorization', token);

async function rowCounts() {
  const tables = ['movies', 'movie_versions', 'audit_logs'];
  return Promise.all(
    tables.map(async (table) => Number((await db(table).count({ n: '*' }).first())?.n)),
  );
}

describe('access', () => {
  it('requires a signed-in admin with movies:manage', async () => {
    await request(app).get(`${search}?q=dune`).expect(401);
    for (const role of ['customer', 'staff', 'manager'] as const) {
      const res = await request(app)
        .get(`${search}/1`)
        .set('authorization', await bearer(role))
        .expect(403);
      expect(res.body.code).toBe('FORBIDDEN');
    }
  });
});

describe('GET /admin/movie-imports/tmdb', () => {
  it('returns a page of TMDB results without writing to the database', async () => {
    const before = await rowCounts();
    const spy = vi.spyOn(TmdbClient.prototype, 'search').mockResolvedValue({
      page: 2,
      total_results: 21,
      results: [{ id: 1, title: 'Dune', release_date: '', poster_path: '/a.jpg' }],
    });

    const res = await get(`${search}?q=%20dune%20&page=2`).expect(200);

    expect(spy).toHaveBeenCalledWith('dune', 2, 'vi-VN');
    expect(res.body.data).toEqual([
      {
        tmdbId: 1,
        title: 'Dune',
        originalTitle: null,
        releaseDate: null,
        posterUrl: 'https://image.tmdb.org/t/p/w500/a.jpg',
      },
    ]);
    expect(res.body.meta).toMatchObject({ page: 2, limit: 20, total: 21, totalPages: 2 });
    expect(await rowCounts()).toEqual(before);
  });

  it.each([
    ['', 'q'],
    ['?q=%20%20', 'q'],
    [`?q=${'x'.repeat(101)}`, 'q'],
    ['?q=dune&page=0', 'page'],
    ['?q=dune&page=501', 'page'],
    ['?q=dune&language=fr-FR', 'language'],
  ])('rejects %s with 400 before calling TMDB', async (query, field) => {
    const spy = vi.spyOn(TmdbClient.prototype, 'search');
    const res = await get(search + query).expect(400);
    expect(res.body.code).toBe('VALIDATION');
    expect(res.body.errors).toEqual([expect.objectContaining({ field })]);
    expect(spy).not.toHaveBeenCalled();
  });

  it('answers 503 MOVIE_IMPORT.NOT_CONFIGURED when no token is set', async () => {
    const res = await get(`${search}?q=dune`, unconfigured).expect(503);
    expect(res.body.code).toBe('MOVIE_IMPORT.NOT_CONFIGURED');
  });
});

describe('GET /admin/movie-imports/tmdb/:tmdbId', () => {
  it('returns form values without writing to the database', async () => {
    const before = await rowCounts();
    const spy = vi.spyOn(TmdbClient.prototype, 'movie').mockResolvedValue(dune);

    const res = await get(`${search}/438631?language=en-US`).expect(200);

    expect(spy).toHaveBeenCalledWith(438631, 'en-US');
    expect(res.body.data).toMatchObject({
      tmdbId: 438631,
      title: 'Dune',
      durationMinutes: 155,
      genres: ['Sci-Fi'],
      unmatchedGenres: [],
      castNames: ['Timothée Chalamet'],
      backdropUrl: null,
    });
    expect(res.body.data).not.toHaveProperty('ageRating');
    expect(await rowCounts()).toEqual(before);
  });

  it.each(['0', 'abc', '1.5', '2147483648'])('rejects tmdbId %s with 400', async (id) => {
    const res = await get(`${search}/${id}`).expect(400);
    expect(res.body.code).toBe('VALIDATION');
  });

  it.each([
    ['MOVIE_IMPORT.NOT_FOUND', 404],
    ['MOVIE_IMPORT.UNAVAILABLE', 503],
    ['MOVIE_IMPORT.BAD_GATEWAY', 502],
    ['MOVIE_IMPORT.TIMEOUT', 504],
  ] as const)('answers %s with %i in the error envelope', async (code, status) => {
    vi.spyOn(TmdbClient.prototype, 'movie').mockRejectedValue(
      new MovieException(code, 'TMDB failed', undefined, { upstream: 'tmdb' }),
    );

    const res = await get(`${search}/1`).expect(status);

    expect(res.body).toMatchObject({ success: false, code });
    expect(JSON.stringify(res.body)).not.toContain(TOKEN);
  });
});

describe('rate limit', () => {
  it('limits each admin to 60 TMDB lookups a minute across both routes', async () => {
    vi.spyOn(TmdbClient.prototype, 'movie').mockResolvedValue(dune);
    const limited = createTestApp({ db, env: { TMDB_ACCESS_TOKEN: TOKEN } });

    for (let i = 0; i < 60; i++) await get(`${search}/1`, limited).expect(200);
    const res = await get(`${search}?q=dune`, limited).expect(429);
    expect(res.body.code).toBe('TOO_MANY_REQUESTS');
  });
});
