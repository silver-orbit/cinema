import { bearer } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { useMovieVersionFixture, type ErrorBody, type Version } from './movie-version.fixture';
const fixture = useMovieVersionFixture();
const { db, app, base, create, createVersion, list, code, auditActions } = fixture;
type VersionPage = { data: Version[]; meta: { total: number } };
describe('create', () => {
  it('adds a version to a draft movie with defaults and audits it', async () => {
    const version = await createVersion({ ...base, audioLanguageCode: ' VI ', movieId: 'x' });
    expect(version).toMatchObject({
      movieId: fixture.movieId,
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
      .post(`/api/v1/admin/movies/${fixture.movieId}/versions`)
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
