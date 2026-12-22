import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, bearer, createTestApp } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

const { db } = useTestDb();
const app = createTestApp({ db });
const admin = makeUserRow();
const path = '/api/v1/admin/movies';
let token: string;

beforeEach(async () => {
  await db('users').insert({ ...admin, role: 'admin' });
  token = await adminBearer(db, admin.id);
});

const create = (body: object) => request(app).post(path).set('authorization', token).send(body);
const patch = (id: string, body: object) =>
  request(app).patch(`${path}/${id}`).set('authorization', token).send(body);
const remove = (id: string) => request(app).delete(`${path}/${id}`).set('authorization', token);
const list = (query: string) => request(app).get(`${path}?${query}`).set('authorization', token);

type Movie = { id: string; slug: string; genres: string[] };
type MoviePage = { data: Movie[]; meta: { total: number; page: number } };
const createId = async (body: object) =>
  ((await create(body).expect(201)).body as { data: Movie }).data.id;
const slugs = async (query: string) =>
  ((await list(query).expect(200)).body as MoviePage).data.map((m) => m.slug);

const publishable = {
  durationMinutes: 120,
  releaseDate: '2026-12-20',
  ageRating: 'T13',
  posterUrl: 'https://img.example/poster.jpg',
};

async function auditActions(targetId: string) {
  const rows = await db('audit_logs').where({ target_id: targetId }).orderBy('created_at');
  return rows.map((row: { action: string }) => row.action);
}

/** Schedules a screening of `movieId` that starts `hours` from now. */
async function schedule(hours: number, status = 'draft') {
  const fixture = await createCatalogFixture(db);
  const start = new Date(Date.now() + hours * 3_600_000);
  const end = new Date(start.getTime() + 90 * 60_000);
  await db('showtimes').insert({
    ...fixture.screening,
    status,
    cancelled_at: status === 'cancelled' ? db.fn.now() : null,
    cancel_reason: status === 'cancelled' ? 'other' : null,
    start_at: start,
    end_at: end,
    blocked_until: new Date(end.getTime() + 15 * 60_000),
    sales_close_at: start,
  });
  return fixture;
}

it('reserves the suggestions route on create and rename', async () => {
  await create({ title: 'Suggestions', slug: 'suggestions' }).expect(400);
  const id = await createId({ title: 'Suggestions', slug: ' suggestions-2 ' });
  await patch(id, { slug: 'suggestions' }).expect(400);
});

describe('create', () => {
  it('saves a draft with only title and slug and audits it', async () => {
    const res = await create({ title: ' Dune ', slug: 'dune', unknown: 1, status: 'published' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      title: 'Dune',
      slug: 'dune',
      status: 'draft',
      genres: [],
      castNames: [],
      durationMinutes: null,
      isFeatured: false,
    });
    expect(await auditActions(res.body.data.id)).toEqual(['movie.create']);
  });

  it('keeps genre and name order', async () => {
    const res = await create({
      title: 'Interstellar',
      slug: 'interstellar',
      genres: ['Sci-Fi', 'Adventure', 'Drama'],
      directorNames: ['Christopher Nolan'],
      castNames: ['Matthew McConaughey', 'Anne Hathaway'],
      tmdbId: 157336,
      ...publishable,
    }).expect(201);
    expect(res.body.data).toMatchObject({
      genres: ['Sci-Fi', 'Adventure', 'Drama'],
      castNames: ['Matthew McConaughey', 'Anne Hathaway'],
      tmdbId: 157336,
      releaseDate: '2026-12-20',
    });
  });

  it.each([
    [{ genres: ['Science Fiction'] }, 'genres.0'],
    [{ genres: ['Action', 'Action'] }, 'genres'],
    [{ slug: 'Dune Part 2' }, 'slug'],
    [{ durationMinutes: 0 }, 'durationMinutes'],
    [{ releaseDate: '2026-02-30' }, 'releaseDate'],
    [{ releaseDate: '0000-01-01' }, 'releaseDate'],
    [{ posterUrl: 'javascript:alert(1)' }, 'posterUrl'],
    [{ title: '   ' }, 'title'],
    [{ castNames: ['A', 'A'] }, 'castNames'],
  ])('rejects invalid input %j', async (input, field) => {
    const res = await create({ title: 'Dune', slug: 'dune', ...input }).expect(400);
    expect(res.body.errors.map((d: { field: string }) => d.field)).toContain(field);
    expect(await db('movies').count({ n: '*' }).first()).toEqual({ n: '0' });
  });

  it('returns 409 for a taken slug or TMDB id', async () => {
    await create({ title: 'Dune', slug: 'dune', tmdbId: 438631 }).expect(201);
    const slug = await create({ title: 'Other', slug: 'dune' }).expect(409);
    expect(slug.body.code).toBe('MOVIE.SLUG_TAKEN');
    const tmdb = await create({ title: 'Other', slug: 'other', tmdbId: 438631 }).expect(409);
    expect(tmdb.body.code).toBe('MOVIE.TMDB_TAKEN');
  });

  it('is limited to admins', async () => {
    await request(app)
      .post(path)
      .set('authorization', await bearer('customer'))
      .send({ title: 'Dune', slug: 'dune' })
      .expect(403);
    await request(app).post(path).send({ title: 'Dune', slug: 'dune' }).expect(401);
  });
});

describe('list and read', () => {
  beforeEach(async () => {
    await create({ title: 'Alpha', slug: 'alpha', genres: ['Action', 'Sci-Fi'] }).expect(201);
    await create({ title: 'Beta 100%', slug: 'beta', genres: ['Drama'], ...publishable });
    await create({ title: 'Gamma', slug: 'gamma', originalTitle: 'Γάμμα', genres: ['Sci-Fi'] });
  });

  it('filters by one genre, q and status', async () => {
    expect(await slugs('genre=Sci-Fi&sort=title:asc')).toEqual(['alpha', 'gamma']);
    const scifi = (await list('genre=Sci-Fi').expect(200)).body as MoviePage;
    expect(scifi.meta).toMatchObject({ total: 2, page: 1 });
    expect(await slugs('q=100%25')).toEqual(['beta']);
    expect(await slugs('q=Γάμμα')).toEqual(['gamma']);
    expect(await slugs('status=published')).toEqual([]);
    await list('genre=Science%20Fiction').expect(400);
    await list('sort=status:asc').expect(400);
  });

  it('puts undated movies last and pages stably', async () => {
    const page = (await list('sort=releaseDate:desc&limit=2&page=1').expect(200)).body as MoviePage;
    expect(page.data[0]?.slug).toBe('beta');
    expect(page.meta.total).toBe(3);
  });

  it('reads one movie and returns 404 for an unknown id', async () => {
    const { id } = (await db<Movie>('movies').where({ slug: 'alpha' }).first('id'))!;
    const res = await request(app).get(`${path}/${id.toUpperCase()}`).set('authorization', token);
    expect(res.body.data).toMatchObject({ id, slug: 'alpha' });
    const missing = await request(app)
      .get(`${path}/${randomUUID()}`)
      .set('authorization', token)
      .expect(404);
    expect(missing.body.code).toBe('MOVIE.NOT_FOUND');
  });
});

describe('update', () => {
  it('keeps missing fields, clears with null and replaces genres', async () => {
    const id = await createId({
      title: 'Dune',
      slug: 'dune',
      synopsis: 'Desert',
      genres: ['Action', 'Sci-Fi'],
    });
    const res = await patch(id, { synopsis: null, genres: ['Sci-Fi', 'Adventure'] }).expect(200);
    expect(res.body.data).toMatchObject({
      title: 'Dune',
      synopsis: null,
      genres: ['Sci-Fi', 'Adventure'],
    });
    const cleared = (await patch(id, { genres: [] }).expect(200)).body as { data: Movie };
    expect(cleared.data.genres).toEqual([]);
    const log = await db<{ target_id: string; action: string; changes: unknown }>('audit_logs')
      .where({ target_id: id, action: 'movie.update' })
      .first();
    expect(log?.changes).toEqual({
      synopsis: ['Desert', null],
      genres: [
        ['Action', 'Sci-Fi'],
        ['Sci-Fi', 'Adventure'],
      ],
    });
  });

  it('does not audit a request that changes nothing', async () => {
    const id = await createId({ title: 'Dune', slug: 'dune' });
    await patch(id, { title: 'Dune' }).expect(200);
    expect(await auditActions(id)).toEqual(['movie.create']);
  });

  it('rejects year 0000 with 400 and still accepts null', async () => {
    const id = await createId({ title: 'Dune', slug: 'dune', releaseDate: '2026-12-20' });
    const res = await patch(id, { releaseDate: '0000-01-01' }).expect(400);
    expect(res.body).toMatchObject({ errors: [expect.objectContaining({ field: 'releaseDate' })] });
    await patch(id, { releaseDate: null }).expect(200);
  });

  it('rejects an empty body and status changes', async () => {
    const id = await createId({ title: 'Dune', slug: 'dune' });
    await patch(id, {}).expect(400);
    await patch(id, { status: 'published' }).expect(400);
    await patch(randomUUID(), { title: 'X' }).expect(404);
  });

  it('returns 409 when the new slug is taken', async () => {
    await create({ title: 'Dune', slug: 'dune' });
    const id = await createId({ title: 'Other', slug: 'other' });
    expect((await patch(id, { slug: 'dune' }).expect(409)).body.code).toBe('MOVIE.SLUG_TAKEN');
  });

  it('keeps the fields a published movie needs', async () => {
    const id = await createId({ title: 'Dune', slug: 'dune', ...publishable });
    await db('movies').where({ id }).update({ status: 'published' });
    const res = await patch(id, { posterUrl: null }).expect(422);
    expect(res.body).toMatchObject({ code: 'MOVIE.INCOMPLETE' });
    await patch(id, { posterUrl: 'https://img.example/new.jpg' }).expect(200);
  });

  it('blocks a duration change while screenings are upcoming', async () => {
    const { movieId } = await schedule(48);
    const res = await patch(movieId, { durationMinutes: 150, title: 'New' }).expect(409);
    expect(res.body.code).toBe('MOVIE.SCHEDULED');
    expect(await db('movies').where({ id: movieId }).first()).toMatchObject({ title: 'Movie' });
    await patch(movieId, { title: 'Renamed' }).expect(200);
  });

  it('allows a duration change once screenings ended and leaves them unchanged', async () => {
    const { movieId } = await schedule(-48);
    await patch(movieId, { durationMinutes: 150 }).expect(200);
    const showtime = await db<{ movie_id: string; duration_minutes: number }>('showtimes')
      .where({ movie_id: movieId })
      .first();
    expect(showtime).toMatchObject({ duration_minutes: 90 });
  });
});

describe('delete', () => {
  it('deletes an unreferenced draft and audits it', async () => {
    const id = await createId({ title: 'Dune', slug: 'dune' });
    await remove(id).expect(204);
    expect(await db('movies').where({ id }).first()).toBeUndefined();
    expect(await auditActions(id)).toEqual(['movie.create', 'movie.delete']);
    await remove(id).expect(404);
  });

  it('returns 422 for a published movie', async () => {
    const id = await createId({ title: 'Dune', slug: 'dune', ...publishable });
    await db('movies').where({ id }).update({ status: 'published' });
    expect((await remove(id).expect(422)).body.code).toBe('MOVIE.NOT_DRAFT');
  });

  it('returns 409 for a draft that has a version but no screening', async () => {
    const id = await createId({ title: 'Dune', slug: 'dune' });
    await db('movie_versions').insert({
      movie_id: id,
      dimension: '2D',
      experience: 'STANDARD',
      audio_language_code: 'en',
    });
    expect((await remove(id).expect(409)).body.code).toBe('MOVIE.IN_USE');
    expect(await db('movies').where({ id }).first()).toBeDefined();
    expect(await auditActions(id)).toEqual(['movie.create']);
  });

  it('returns 409 while even a cancelled screening references the movie', async () => {
    const { movieId } = await schedule(24, 'cancelled');
    expect((await remove(movieId).expect(409)).body.code).toBe('MOVIE.IN_USE');
    expect(await db('movies').where({ id: movieId }).first()).toBeDefined();
  });
});
