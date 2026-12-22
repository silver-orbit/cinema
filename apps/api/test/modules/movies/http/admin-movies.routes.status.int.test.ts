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
let token: string;

type ErrorBody = { code: string; errors?: { field: string }[] };
type MovieBody = { data: { id: string; status: string } };

beforeEach(async () => {
  await db('users').insert({ ...admin, role: 'admin' });
  token = await adminBearer(db, admin.id);
});

const post = (id: string, action: 'publish' | 'archive') =>
  request(app).post(`/api/v1/admin/movies/${id}/${action}`).set('authorization', token);
const status = async (id: string) =>
  (await db<{ id: string; status: string }>('movies').where({ id }).first())?.status;

async function auditActions(targetId: string) {
  const rows = await db<{ target_id: string; action: string; created_at: Date }>('audit_logs')
    .where({ target_id: targetId })
    .orderBy('created_at');
  return rows.map((row) => row.action);
}

const publishable = {
  duration_minutes: 155,
  release_date: '2026-12-20',
  age_rating: 'T13',
  poster_url: 'https://img.example/dune.jpg',
};

/** The fixture movie with one active version, ready to publish. */
async function readyMovie() {
  const fixture = await createCatalogFixture(db);
  await db('movies').where({ id: fixture.movieId }).update(publishable);
  return fixture;
}

/** A screening of the fixture movie starting `hours` from now. */
async function schedule(fixture: Awaited<ReturnType<typeof readyMovie>>, hours: number) {
  const start = new Date(Date.now() + hours * 3_600_000);
  const end = new Date(start.getTime() + 90 * 60_000);
  await db('showtimes').insert({
    ...fixture.screening,
    start_at: start,
    end_at: end,
    blocked_until: new Date(end.getTime() + 15 * 60_000),
    sales_close_at: start,
  });
}

describe('published movie versions', () => {
  const deactivate = (id: string) =>
    request(app)
      .patch(`/api/v1/admin/movie-versions/${id}`)
      .set('authorization', token)
      .send({ status: 'inactive' });
  const remove = (id: string) =>
    request(app).delete(`/api/v1/admin/movie-versions/${id}`).set('authorization', token);

  it('protects the last active version until archive and ignores inactive alternatives', async () => {
    const { movieId, versionId, version } = await readyMovie();
    const inactiveId = randomUUID();
    await db('movie_versions').insert({
      ...version,
      id: inactiveId,
      audio_language_code: 'vi',
      status: 'inactive',
    });
    await post(movieId, 'publish').expect(200);
    for (const change of [deactivate, remove]) {
      const response = await change(versionId).expect(409);
      expect(response.body).toMatchObject({ code: 'MOVIE_VERSION.LAST_ACTIVE' });
    }
    expect(await auditActions(versionId)).toEqual([]);
    await remove(inactiveId).expect(204);
    await post(movieId, 'archive').expect(200);
    await deactivate(versionId).expect(200);
    await remove(versionId).expect(204);
    await post(movieId, 'publish').expect(422);
  });

  it('keeps one active version when deletion and deactivation race', async () => {
    const { movieId, versionId, version } = await readyMovie();
    const otherId = randomUUID();
    await db('movie_versions').insert({ ...version, id: otherId, audio_language_code: 'vi' });
    await post(movieId, 'publish').expect(200);
    const [patch, deletion] = await Promise.all([deactivate(versionId), remove(otherId)]);
    expect([
      [200, 409],
      [409, 204],
    ]).toContainEqual([patch.status, deletion.status]);
    expect((patch.status === 409 ? patch : deletion).body).toMatchObject({
      code: 'MOVIE_VERSION.LAST_ACTIVE',
    });
    expect(
      await db('movie_versions').where({ movie_id: movieId, status: 'active' }).select('id'),
    ).toHaveLength(1);
  });
});

describe('publish', () => {
  it('lists every missing field and the missing version at once', async () => {
    const id = randomUUID();
    await db('movies').insert({ id, title: 'Draft', slug: 'draft' });
    const res = await post(id, 'publish').expect(422);
    const body = res.body as ErrorBody;
    expect(body.code).toBe('MOVIE.INCOMPLETE');
    expect(body.errors?.map((e) => e.field)).toEqual([
      'durationMinutes',
      'releaseDate',
      'ageRating',
      'posterUrl',
      'versions',
    ]);
    expect(await status(id)).toBe('draft');
  });

  it('needs an active version, not just any version', async () => {
    const { movieId, versionId } = await readyMovie();
    await db('movie_versions').where({ id: versionId }).update({ status: 'inactive' });
    const res = await post(movieId, 'publish').expect(422);
    expect((res.body as ErrorBody).errors?.map((e) => e.field)).toEqual(['versions']);
  });

  it('publishes a complete draft once, and a repeat writes no audit entry', async () => {
    const { movieId } = await readyMovie();
    const res = await post(movieId, 'publish').expect(200);
    expect((res.body as MovieBody).data).toMatchObject({ id: movieId, status: 'published' });
    await post(movieId, 'publish').expect(200);
    expect(await auditActions(movieId)).toEqual(['movie.publish']);
    const log = await db<{ target_id: string; changes: unknown }>('audit_logs')
      .where({ target_id: movieId })
      .first();
    expect(log?.changes).toEqual({ status: ['draft', 'published'] });
  });

  it('returns 404 for an unknown movie and 403 without the permission', async () => {
    expect((await post(randomUUID(), 'publish').expect(404)).body).toMatchObject({
      code: 'MOVIE.NOT_FOUND',
    });
    const { movieId } = await readyMovie();
    await request(app)
      .post(`/api/v1/admin/movies/${movieId}/publish`)
      .set('authorization', await bearer('customer'))
      .expect(403);
    expect(await status(movieId)).toBe('draft');
  });
});

describe('archive', () => {
  it('refuses a draft', async () => {
    const { movieId } = await readyMovie();
    const res = await post(movieId, 'archive').expect(422);
    expect((res.body as ErrorBody).code).toBe('MOVIE.NOT_PUBLISHED');
  });

  it('is blocked by an upcoming screening and never cancels it', async () => {
    const fixture = await readyMovie();
    await post(fixture.movieId, 'publish').expect(200);
    await schedule(fixture, 48);
    const res = await post(fixture.movieId, 'archive').expect(409);
    expect((res.body as ErrorBody).code).toBe('MOVIE.SCHEDULED');
    expect(await status(fixture.movieId)).toBe('published');
    expect(await db('showtimes').where({ status: 'cancelled' }).first()).toBeUndefined();
  });

  it('archives with only past screenings, repeats quietly, and publishes again', async () => {
    const fixture = await readyMovie();
    await post(fixture.movieId, 'publish').expect(200);
    await schedule(fixture, -48);

    const archived = await post(fixture.movieId, 'archive').expect(200);
    expect((archived.body as MovieBody).data.status).toBe('archived');
    await post(fixture.movieId, 'archive').expect(200);
    // Versions and history stay; archiving deletes nothing.
    expect(await db('movie_versions').where({ movie_id: fixture.movieId })).toHaveLength(1);
    expect(await db('showtimes').where({ movie_id: fixture.movieId })).toHaveLength(1);

    await post(fixture.movieId, 'publish').expect(200);
    expect(await status(fixture.movieId)).toBe('published');
    expect(await auditActions(fixture.movieId)).toEqual([
      'movie.publish',
      'movie.archive',
      'movie.publish',
    ]);
  });
});
