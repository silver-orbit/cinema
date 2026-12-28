import { createCatalogFixture } from '@test/support/factories/catalog';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { useMovieVersionFixture, type Version } from './movie-version.fixture';
const fixture = useMovieVersionFixture();
const { db, app, base, createVersion, code, auditActions } = fixture;
const patch = (id: string, body: object) =>
  request(app)
    .patch(`/api/v1/admin/movie-versions/${id}`)
    .set('authorization', fixture.token)
    .send(body);
const remove = (id: string) =>
  request(app).delete(`/api/v1/admin/movie-versions/${id}`).set('authorization', fixture.token);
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
      request(app)
        .delete(`/api/v1/admin/movies/${fixture.movieId}`)
        .set('authorization', fixture.token);
    expect(code(await deleteMovie().expect(409))).toBe('MOVIE.IN_USE');
    await remove(version.id).expect(204);
    await deleteMovie().expect(204);
  });
});
