import { randomUUID } from 'node:crypto';
import type { Role } from '@repo/contracts';
import { describe, expect, it } from 'vitest';
import { AccessTokenService } from '@/common/auth';
import { CINEMA_ERROR_CODE } from '@/modules/cinemas/cinemas.errors';
import { useTestDb } from '@test/support/database';
import { makeUserRow } from '@test/support/factories/users';
import { createTestApp, serve, testConfig } from '@test/support/helpers';

const { db } = useTestDb();
const app = createTestApp({ db });
const origin = await serve(app);

type PublicCinema = {
  id: string;
  name: string;
  slug: string;
  streetAddress: string;
  ward: string;
  province: string;
  phone: string | null;
} & Record<string, unknown>;

type PublicRoom = {
  id: string;
  name: string;
  experiences: string[];
  supports3D: boolean;
} & Record<string, unknown>;

type PageBody = {
  data: PublicCinema[];
  meta: { page: number; limit: number; total: number; totalPages: number };
};

type DetailBody = {
  data: PublicCinema & { rooms: PublicRoom[] };
};

type ErrorBody = { code: string };

async function readJson<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

async function insertCinema(slug: string, fields: Record<string, unknown> = {}) {
  const id = randomUUID();
  await db('cinemas').insert({
    id,
    name: `Cinema ${slug}`,
    slug,
    street_address: '116 Nguyen Du',
    ward: 'Ben Thanh',
    province: 'Ho Chi Minh',
    phone: '02838221111',
    status: 'active',
    ...fields,
  });
  return id;
}

async function insertRoom(cinemaId: string, code: string, fields: Record<string, unknown> = {}) {
  const id = randomUUID();
  await db('rooms').insert({
    id,
    cinema_id: cinemaId,
    code,
    name: `Hall ${code}`,
    experiences: ['STANDARD'],
    supports_3d: false,
    status: 'active',
    ...fields,
  });
  return id;
}

async function userBearer(role: Role, cinemaId?: string) {
  const user = makeUserRow();
  await db('users').insert({
    ...user,
    role,
    cinema_id: cinemaId ?? null,
  });
  const sessionId = randomUUID();
  const later = new Date(Date.now() + 600_000);
  await db('auth_sessions').insert({
    id: sessionId,
    user_id: user.id,
    remember: false,
    last_refreshed_at: new Date(),
    idle_expires_at: later,
    absolute_expires_at: later,
  });
  const token = await new AccessTokenService(testConfig().auth.jwt).issue({
    userId: user.id,
    sessionId,
    role,
    cinemaId,
  });
  return `Bearer ${token}`;
}

const list = (query = '', headers?: HeadersInit) =>
  fetch(`${origin}/api/v1/catalog/cinemas${query ? `?${query}` : ''}`, { headers });
const detail = (slug: string, headers?: HeadersInit) =>
  fetch(`${origin}/api/v1/catalog/cinemas/${slug}`, { headers });
const slugs = (body: PageBody) => body.data.map((c) => c.slug);

describe('/api/v1/catalog/cinemas with Postgres', () => {
  it('lists only active cinemas and omits operational fields', async () => {
    await insertCinema('shown-active');
    await insertCinema('hidden-draft', { status: 'draft' });
    await insertCinema('hidden-inactive', { status: 'inactive' });
    await insertCinema('hidden-closed', { status: 'closed' });

    const res = await list();
    expect(res.status).toBe(200);
    const body = await readJson<PageBody>(res);

    expect(slugs(body)).toEqual(['shown-active']);
    expect(body.meta.total).toBe(1);
    expect(Object.keys(body.data[0]!).sort()).toEqual(
      ['id', 'name', 'slug', 'streetAddress', 'ward', 'province', 'phone'].sort(),
    );
  });

  it('filters by province and escaped q before paging, and returns empty pages cleanly', async () => {
    await insertCinema('alpha-hcm', {
      name: 'Alpha 100% Saigon',
      street_address: '10 Le Loi',
      province: 'Ho Chi Minh',
    });
    await insertCinema('beta-hcm', {
      name: 'Beta Saigon',
      street_address: '20 Nguyen Hue',
      province: 'Ho Chi Minh',
    });
    await insertCinema('alpha-hn', {
      name: 'Alpha Hanoi',
      street_address: '191 Ba Trieu',
      ward: 'Le Dai Hanh',
      province: 'Ha Noi',
    });
    await insertCinema('draft-hcm', {
      name: 'Draft 100% Saigon',
      province: 'Ho Chi Minh',
      status: 'draft',
    });

    const page2 = await readJson<PageBody>(
      await list('province=Ho%20Chi%20Minh&sort=name:asc&limit=1&page=2'),
    );
    expect(slugs(page2)).toEqual(['beta-hcm']);
    expect(page2.meta).toMatchObject({ page: 2, limit: 1, total: 2 });

    // Literal % in q is escaped and matches only Alpha 100% Saigon.
    const percentSearch = await readJson<PageBody>(await list('q=100%25'));
    expect(slugs(percentSearch)).toEqual(['alpha-hcm']);

    // Address/ward search finds Hanoi cinema.
    const addressSearch = await readJson<PageBody>(await list('q=ba%20trieu'));
    expect(slugs(addressSearch)).toEqual(['alpha-hn']);

    // Empty page when no province matches or page exceeds total.
    const emptyProvince = await readJson<PageBody>(await list('province=Da%20Nang'));
    expect(emptyProvince.data).toEqual([]);
    expect(emptyProvince.meta).toMatchObject({ page: 1, limit: 20, total: 0, totalPages: 0 });

    const outOfRangePage = await readJson<PageBody>(await list('page=5&limit=20'));
    expect(outOfRangePage.data).toEqual([]);
    expect(outOfRangePage.meta.total).toBe(3);
  });

  it('returns active cinema detail with id, slug and active room summaries, and 404 for hidden or unknown slugs', async () => {
    const activeId = await insertCinema('cts-landmark', {
      name: 'CTS Landmark 81',
      street_address: '720A Dien Bien Phu',
      ward: 'Vinhomes Tan Cang',
      province: 'Ho Chi Minh',
      phone: null,
    });
    const imaxRoomId = await insertRoom(activeId, 'R02', {
      name: 'Hall A - IMAX',
      experiences: ['IMAX', 'DOLBY_ATMOS'],
      supports_3d: true,
      status: 'active',
    });
    const standardRoomId = await insertRoom(activeId, 'R01', {
      name: 'Hall B - Standard',
      experiences: ['STANDARD'],
      supports_3d: false,
      status: 'active',
    });
    await insertRoom(activeId, 'R03', { name: 'Hall C - Draft', status: 'draft' });
    await insertRoom(activeId, 'R04', { name: 'Hall D - Inactive', status: 'inactive' });
    await insertRoom(activeId, 'R05', { name: 'Hall E - Closed', status: 'closed' });

    await insertCinema('draft-landmark', { status: 'draft' });
    await insertCinema('inactive-landmark', { status: 'inactive' });
    await insertCinema('closed-landmark', { status: 'closed' });

    const detailRes = await detail('cts-landmark');
    expect(detailRes.status).toBe(200);
    const detailBody = await readJson<DetailBody>(detailRes);

    expect(detailBody.data).toEqual({
      id: activeId,
      name: 'CTS Landmark 81',
      slug: 'cts-landmark',
      streetAddress: '720A Dien Bien Phu',
      ward: 'Vinhomes Tan Cang',
      province: 'Ho Chi Minh',
      phone: null,
      rooms: [
        {
          id: imaxRoomId,
          name: 'Hall A - IMAX',
          experiences: ['IMAX', 'DOLBY_ATMOS'],
          supports3D: true,
        },
        {
          id: standardRoomId,
          name: 'Hall B - Standard',
          experiences: ['STANDARD'],
          supports3D: false,
        },
      ],
    });
    expect(detailBody.data).not.toHaveProperty('status');
    expect(detailBody.data).not.toHaveProperty('createdAt');
    expect(detailBody.data.rooms[0]).not.toHaveProperty('code');
    expect(detailBody.data.rooms[0]).not.toHaveProperty('status');

    for (const badSlug of [
      'draft-landmark',
      'inactive-landmark',
      'closed-landmark',
      'unknown-cinema',
      'NOT%20A%20SLUG',
      'landmark%00',
    ]) {
      const res = await detail(badSlug);
      expect(res.status).toBe(404);
      const err = await readJson<ErrorBody>(res);
      expect(err.code).toBe(CINEMA_ERROR_CODE.NOT_FOUND);
    }
  });

  it('allows an authenticated staff user scoped to one cinema to browse the entire public chain', async () => {
    const hcmId = await insertCinema('cts-saigon', {
      name: 'CTS Saigon',
      province: 'Ho Chi Minh',
    });
    const hanoiId = await insertCinema('cts-hanoi', {
      name: 'CTS Hanoi',
      province: 'Ha Noi',
    });

    const staffToken = await userBearer('staff', hcmId);

    // Staff endpoint /api/v1/cinemas/:id enforces scope (404 on Hanoi cinema).
    const staffRestricted = await fetch(`${origin}/api/v1/cinemas/${hanoiId}`, {
      headers: { authorization: staffToken },
    });
    expect(staffRestricted.status).toBe(404);

    // Public catalog endpoints ignore staff JWT cinema scope and return the whole active chain.
    const catalogListRes = await list('', { authorization: staffToken });
    expect(catalogListRes.status).toBe(200);
    const catalogList = await readJson<PageBody>(catalogListRes);
    expect(slugs(catalogList)).toEqual(['cts-hanoi', 'cts-saigon']);

    const catalogDetailRes = await detail('cts-hanoi', { authorization: staffToken });
    expect(catalogDetailRes.status).toBe(200);
    const catalogDetail = await readJson<DetailBody>(catalogDetailRes);
    expect(catalogDetail.data).toMatchObject({ id: hanoiId, slug: 'cts-hanoi' });
  });
});
