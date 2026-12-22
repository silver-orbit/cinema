import { useTestDb } from '@test/support/database';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, createTestApp } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach } from 'vitest';

export type Version = {
  id: string;
  movieId: string;
  dimension: string;
  experience: string;
  audioLanguageCode: string;
  subtitleLanguageCode: string | null;
  status: string;
};

export type ErrorBody = { code: string; errors?: { field: string }[] };

export function useMovieVersionFixture() {
  const { db } = useTestDb();
  const app = createTestApp({ db });
  const admin = makeUserRow();
  let token: string;
  let movieId: string;

  beforeEach(async () => {
    await db('users').insert({ ...admin, role: 'admin' });
    token = await adminBearer(db, admin.id);
    movieId = randomUUID();
    // A draft with no metadata yet: versions are set up before publishing.
    await db('movies').insert({ id: movieId, title: 'Dune', slug: 'dune' });
  });

  const base = { dimension: '2D', experience: 'STANDARD', audioLanguageCode: 'en' };
  const create = (body: object, id = movieId) =>
    request(app).post(`/api/v1/admin/movies/${id}/versions`).set('authorization', token).send(body);
  const createVersion = async (body: object = base, id = movieId) =>
    ((await create(body, id).expect(201)).body as { data: Version }).data;
  const list = (query = '', id = movieId) =>
    request(app).get(`/api/v1/admin/movies/${id}/versions?${query}`).set('authorization', token);
  const code = (res: { body: unknown }) => (res.body as ErrorBody).code;

  async function auditActions(targetId: string) {
    const rows = await db<{ target_id: string; action: string; created_at: Date }>('audit_logs')
      .where({ target_id: targetId })
      .orderBy('created_at');
    return rows.map((row) => row.action);
  }

  return {
    db,
    app,
    base,
    create,
    createVersion,
    list,
    code,
    auditActions,
    get token() {
      return token;
    },
    get movieId() {
      return movieId;
    },
  };
}
