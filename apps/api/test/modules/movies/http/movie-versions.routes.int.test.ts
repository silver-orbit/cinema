import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, bearer, createTestApp } from '@test/support/helpers';

const { db } = useTestDb();
const app = createTestApp({ db });
const admin = makeUserRow();
let token: string;
let movieId: string;

type Version = {
  id: string;
  movieId: string;
  dimension: string;
  experience: string;
  audioLanguageCode: string;
  subtitleLanguageCode: string | null;
  status: string;
};
type VersionPage = { data: Version[]; meta: { total: number } };
type ErrorBody = { code: string; errors?: { field: string }[] };

beforeEach(async () => {
  await db('users').insert({ ...admin, role: 'admin' });
  token = await adminBearer(db, admin.id);
  movieId = randomUUID();
  // A draft with no metadata yet: versions are set up before publishing.
  await db('movies').insert({ id: movieId, title: 'Dune', slug: 'dune' });
});

const base = { dimension: '2D', experience: 'STANDARD', audioLanguageCode: 'en' };
const create = (body: object, id = movieId) =>
  request(app).post(`/api/v1/movies/${id}/versions`).set('authorization', token).send(body);
const createVersion = async (body: object = base, id = movieId) =>
  ((await create(body, id).expect(201)).body as { data: Version }).data;
const list = (query = '', id = movieId) =>
  request(app).get(`/api/v1/movies/${id}/versions?${query}`).set('authorization', token);
const patch = (id: string, body: object) =>
  request(app).patch(`/api/v1/movie-versions/${id}`).set('authorization', token).send(body);
const remove = (id: string) =>
  request(app).delete(`/api/v1/movie-versions/${id}`).set('authorization', token);
const code = (res: { body: unknown }) => (res.body as ErrorBody).code;

async function auditActions(targetId: string) {
  const rows = await db<{ target_id: string; action: string; created_at: Date }>('audit_logs')
    .where({ target_id: targetId })
    .orderBy('created_at');
  return rows.map((row) => row.action);
}

/** A version referenced by one screening that starts `hours` from now. */
async function scheduledVersion(hours: number, status = 'draft') {
  const fixture = await createCatalogFixture(db);
  const start = new Date(Date.now() + hours * 3_600_000);
  const end = new Date(start.getTime() + 90 * 60_000);
  await db('showtimes').insert({
    ...fixture.screening,
    status,
    cancelled_at: status === 'cancelled' ? new Date() : null,
    cancel_reason: status === 'cancelled' ? 'other' : null,
    start_at: start,
    end_at: end,
    blocked_until: new Date(end.getTime() + 15 * 60_000),
    sales_close_at: start,
  });
  return fixture.versionId;
}

describe('create', () => {
  it('adds a version to a draft movie with defaults and audits it', async () => {
    const version = await createVersion({ ...base, audioLanguageCode: ' VI ', movieId: 'x' });
    expect(version).toMatchObject({
      movieId,
      dimension: '2D',
      experience: 'STANDARD',
      audioLanguageCode: 'vi',
      subtitleLanguageCode: null,
      status: 'active',
    });
    expect(await auditActions(version.id)).toEqual(['movie_version.create']);
  });

  it.each([
    [{ dimension: '4D' }, 'dimension'],
    [{ experience: 'imax' }, 'experience'],
    [{ audioLanguageCode: 'eng' }, 'audioLanguageCode'],
    [{ subtitleLanguageCode: 'v1' }, 'subtitleLanguageCode'],
    [{ status: 'archived' }, 'status'],
    [{ audioLanguageCode: undefined }, 'audioLanguageCode'],
  ])('rejects %j with 400', async (input, field) => {
    const res = await create({ ...base, ...input }).expect(400);
    expect((res.body as ErrorBody).errors?.map((e) => e.field)).toContain(field);
  });

  it('returns 409 for the same combination, two missing subtitles included', async () => {
    await createVersion();
    expect(code(await create(base).expect(409))).toBe('MOVIE_VERSION.DUPLICATE');
    await createVersion({ ...base, subtitleLanguageCode: 'vi' });
    expect(code(await create({ ...base, subtitleLanguageCode: 'vi' }).expect(409))).toBe(
      'MOVIE_VERSION.DUPLICATE',
    );
    await createVersion({ ...base, dimension: '3D' });
    await createVersion({ ...base, experience: 'IMAX' });
  });

  it('returns 404 for an unknown movie and 403 without the permission', async () => {
    expect(code(await create(base, randomUUID()).expect(404))).toBe('MOVIE.NOT_FOUND');
    await request(app)
      .post(`/api/v1/movies/${movieId}/versions`)
      .set('authorization', await bearer('customer'))
      .send(base)
      .expect(403);
  });
});

describe('list', () => {
  it('lists the versions of one movie oldest first, with filters', async () => {
    const first = await createVersion();
    const second = await createVersion({ ...base, dimension: '3D', status: 'inactive' });
    const other = randomUUID();
    await db('movies').insert({ id: other, title: 'Other', slug: 'other' });
    await createVersion(base, other);

    const all = (await list().expect(200)).body as VersionPage;
    expect(all.data.map((v) => v.id)).toEqual([first.id, second.id]);
    expect(all.meta.total).toBe(2);
    const active = (await list('status=active').expect(200)).body as VersionPage;
    expect(active.data.map((v) => v.id)).toEqual([first.id]);
    const threeD = (await list('dimension=3D').expect(200)).body as VersionPage;
    expect(threeD.data.map((v) => v.id)).toEqual([second.id]);
    await list('dimension=4D').expect(400);
    expect(code(await list('', randomUUID()).expect(404))).toBe('MOVIE.NOT_FOUND');
  });
});

describe('update', () => {
  it('changes an unused version, removes subtitles with null and audits it', async () => {
    const version = await createVersion({ ...base, subtitleLanguageCode: 'vi' });
    const res = await patch(version.id, { subtitleLanguageCode: null, experience: 'IMAX' });
    expect(res.status).toBe(200);
    expect((res.body as { data: Version }).data).toMatchObject({
      subtitleLanguageCode: null,
      experience: 'IMAX',
      audioLanguageCode: 'en',
    });
    expect(await auditActions(version.id)).toEqual([
      'movie_version.create',
      'movie_version.update',
    ]);
  });

  it('returns 409 when the change matches another version', async () => {
    await createVersion();
    const version = await createVersion({ ...base, dimension: '3D' });
    expect(code(await patch(version.id, { dimension: '2D' }).expect(409))).toBe(
      'MOVIE_VERSION.DUPLICATE',
    );
  });

  it('rejects an empty body, movieId and an unknown version', async () => {
    const version = await createVersion();
    await patch(version.id, {}).expect(400);
    await patch(version.id, { movieId: randomUUID() }).expect(400);
    expect(code(await patch(randomUUID(), { status: 'inactive' }).expect(404))).toBe(
      'MOVIE_VERSION.NOT_FOUND',
    );
  });

  it('keeps the format of a version even a cancelled screening used', async () => {
    const versionId = await scheduledVersion(24, 'cancelled');
    const res = await patch(versionId, { audioLanguageCode: 'vi' }).expect(409);
    expect(res.body).toMatchObject({
      code: 'MOVIE_VERSION.IN_USE',
      errors: [expect.objectContaining({ field: 'audioLanguageCode' })],
    });
    // Sending the current value is not a change.
    await patch(versionId, { audioLanguageCode: 'en', dimension: '2D' }).expect(200);
  });

  it('blocks deactivating while a screening is upcoming', async () => {
    const versionId = await scheduledVersion(48);
    expect(code(await patch(versionId, { status: 'inactive' }).expect(409))).toBe(
      'MOVIE_VERSION.SCHEDULED',
    );
  });

  it('deactivates and reactivates once screenings ended', async () => {
    const versionId = await scheduledVersion(-48);
    await patch(versionId, { status: 'inactive' }).expect(200);
    await patch(versionId, { status: 'active' }).expect(200);
    expect(await auditActions(versionId)).toEqual([
      'movie_version.status_change',
      'movie_version.status_change',
    ]);
  });
});

describe('delete', () => {
  it('deletes an unused version and audits it', async () => {
    const version = await createVersion();
    await remove(version.id).expect(204);
    expect(await db('movie_versions').where({ id: version.id }).first()).toBeUndefined();
    expect(await auditActions(version.id)).toEqual([
      'movie_version.create',
      'movie_version.delete',
    ]);
    await remove(version.id).expect(404);
  });

  it('returns 409 while even a cancelled screening references the version', async () => {
    const versionId = await scheduledVersion(24, 'cancelled');
    expect(code(await remove(versionId).expect(409))).toBe('MOVIE_VERSION.IN_USE');
    expect(await db('movie_versions').where({ id: versionId }).first()).toBeDefined();
  });

  it('lets the movie be deleted once its last version is gone', async () => {
    const version = await createVersion();
    const deleteMovie = () =>
      request(app).delete(`/api/v1/movies/${movieId}`).set('authorization', token);
    expect(code(await deleteMovie().expect(409))).toBe('MOVIE.IN_USE');
    await remove(version.id).expect(204);
    await deleteMovie().expect(204);
  });
});
