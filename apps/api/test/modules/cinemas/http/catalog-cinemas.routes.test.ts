import { AccessTokenService, createAuthenticate } from '@/common/auth';
import { MODULE_ERROR_HTTP_STATUS } from '@/common/errors';
import { mountRoutes } from '@/common/http';
import { API_PREFIX } from '@/config';
import { CatalogCinemasController } from '@/modules/cinemas/http/catalog-cinemas.controller';
import { catalogCinemasRoutes } from '@/modules/cinemas/http/catalog-cinemas.routes';
import type { CatalogCinemasRepository } from '@/modules/cinemas/model/catalog-cinemas.repository';
import type { Cinema } from '@/modules/cinemas/model/cinemas.model';
import type { Room } from '@/modules/cinemas/model/rooms.model';
import { CatalogCinemasService } from '@/modules/cinemas/services/catalog-cinemas.service';
import { createErrorHandler, notFoundHandler } from '@repo/backend';
import { bearer, serve, testConfig } from '@test/support/helpers';
import express from 'express';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
type CatalogCinemasReader = Pick<CatalogCinemasRepository, 'list' | 'findBySlug' | 'activeRooms'>;

type PublicCinemaBody = {
  id: string;
  name: string;
  slug: string;
  streetAddress: string;
  ward: string;
  province: string;
  phone: string | null;
};

type PublicRoomBody = {
  id: string;
  name: string;
  experiences: string[];
  supports3D: boolean;
};

type PageEnvelope = {
  success: boolean;
  data: PublicCinemaBody[];
  meta: { page: number; limit: number; total: number; totalPages: number };
};

type DetailEnvelope = {
  success: boolean;
  data: PublicCinemaBody & { rooms: PublicRoomBody[] };
};

type ErrorEnvelope = {
  success: boolean;
  code: string;
};

const now = new Date('2026-12-17T00:00:00.000Z');

const hcmCinema: Cinema = {
  id: '00000000-0000-4000-8000-000000000101',
  name: 'Alpha Saigon',
  slug: 'alpha-saigon',
  streetAddress: '116 Nguyen Du',
  ward: 'Ben Thanh',
  province: 'Ho Chi Minh',
  phone: '02838221111',
  status: 'active',
  createdAt: now,
  updatedAt: now,
};

const hanoiCinema: Cinema = {
  id: '00000000-0000-4000-8000-000000000102',
  name: 'Beta Hanoi',
  slug: 'beta-hanoi',
  streetAddress: '191 Ba Trieu',
  ward: 'Le Dai Hanh',
  province: 'Ha Noi',
  phone: null,
  status: 'active',
  createdAt: now,
  updatedAt: now,
};

const draftCinema: Cinema = {
  ...hcmCinema,
  id: '00000000-0000-4000-8000-000000000103',
  name: 'Draft Cinema',
  slug: 'draft-cinema',
  status: 'draft',
};

const inactiveCinema: Cinema = {
  ...hcmCinema,
  id: '00000000-0000-4000-8000-000000000104',
  name: 'Inactive Cinema',
  slug: 'inactive-cinema',
  status: 'inactive',
};

const closedCinema: Cinema = {
  ...hcmCinema,
  id: '00000000-0000-4000-8000-000000000105',
  name: 'Closed Cinema',
  slug: 'closed-cinema',
  status: 'closed',
};

const allCinemas: Cinema[] = [hcmCinema, hanoiCinema, draftCinema, inactiveCinema, closedCinema];

const allRooms: Room[] = [
  {
    id: '00000000-0000-4000-8000-000000000201',
    cinemaId: hanoiCinema.id,
    code: 'R01',
    name: 'Hall 1 IMAX',
    experiences: ['IMAX'],
    supports3D: true,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: '00000000-0000-4000-8000-000000000202',
    cinemaId: hanoiCinema.id,
    code: 'R02',
    name: 'Hall 2 Draft',
    experiences: ['STANDARD'],
    supports3D: false,
    status: 'draft',
    createdAt: now,
    updatedAt: now,
  },
  {
    id: '00000000-0000-4000-8000-000000000203',
    cinemaId: hanoiCinema.id,
    code: 'R03',
    name: 'Hall 3 Closed',
    experiences: ['STANDARD'],
    supports3D: false,
    status: 'closed',
    createdAt: now,
    updatedAt: now,
  },
];

const fakeRepo: CatalogCinemasReader = {
  async list(query) {
    const needle = query.q?.toLowerCase();
    const filtered = allCinemas
      .filter((c) => c.status === 'active')
      .filter((c) => !query.province || c.province === query.province)
      .filter((c) => {
        if (!needle) return true;
        return [c.name, c.slug, c.streetAddress, c.ward, c.province].some((field) =>
          field.toLowerCase().includes(needle),
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const offset = (query.page - 1) * query.limit;
    const items = filtered.slice(offset, offset + query.limit).map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      streetAddress: c.streetAddress,
      ward: c.ward,
      province: c.province,
      phone: c.phone,
    }));
    return { items, page: query.page, limit: query.limit, total: filtered.length };
  },
  async findBySlug(slug) {
    const found = allCinemas.find((c) => c.status === 'active' && c.slug === slug);
    if (!found) return undefined;
    return {
      id: found.id,
      name: found.name,
      slug: found.slug,
      streetAddress: found.streetAddress,
      ward: found.ward,
      province: found.province,
      phone: found.phone,
    };
  },
  async activeRooms(cinemaId) {
    return allRooms
      .filter((r) => r.cinemaId === cinemaId && r.status === 'active')
      .map((r) => ({
        id: r.id,
        name: r.name,
        experiences: [...r.experiences],
        supports3D: r.supports3D,
      }));
  },
};

function buildCatalogTestApp() {
  const app = express();
  const accessTokens = new AccessTokenService(testConfig().auth.jwt);
  const authenticate = createAuthenticate(accessTokens);
  const [group] = catalogCinemasRoutes(
    new CatalogCinemasController(new CatalogCinemasService(fakeRepo as CatalogCinemasRepository), {
      listPublic: vi.fn(),
    }),
  );
  app.use(
    `${API_PREFIX}${group.prefix}`,
    mountRoutes(group, authenticate, (_req, _res, next) => next()),
  );
  app.use(notFoundHandler);
  app.use(createErrorHandler(MODULE_ERROR_HTTP_STATUS));
  return app;
}

const origin = await serve(buildCatalogTestApp());

async function readJson<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

describe('public cinema catalog HTTP routes', () => {
  it('lists active cinemas chain-wide without exposing operational fields', async () => {
    const res = await fetch(`${origin}/api/v1/catalog/cinemas`);
    expect(res.status).toBe(200);

    const body = await readJson<PageEnvelope>(res);
    expect(body.success).toBe(true);
    expect(body.data.map((c) => c.slug)).toEqual(['alpha-saigon', 'beta-hanoi']);
    expect(body.meta).toMatchObject({ page: 1, limit: 20, total: 2 });
    expect(Object.keys(body.data[0]!).sort()).toEqual(
      ['id', 'name', 'slug', 'streetAddress', 'ward', 'province', 'phone'].sort(),
    );
  });

  it('filters by province and q, treats blank filters as unfiltered, and returns empty pages cleanly', async () => {
    const byProvince = await readJson<PageEnvelope>(
      await fetch(`${origin}/api/v1/catalog/cinemas?province=Ha%20Noi`),
    );
    expect(byProvince.data.map((c) => c.slug)).toEqual(['beta-hanoi']);

    const bySearch = await readJson<PageEnvelope>(
      await fetch(`${origin}/api/v1/catalog/cinemas?q=Nguyen%20Du`),
    );
    expect(bySearch.data.map((c) => c.slug)).toEqual(['alpha-saigon']);

    const blankFilters = await readJson<PageEnvelope>(
      await fetch(`${origin}/api/v1/catalog/cinemas?q=%20%20&province=`),
    );
    expect(blankFilters.meta.total).toBe(2);

    const empty = await readJson<PageEnvelope>(
      await fetch(`${origin}/api/v1/catalog/cinemas?province=Can%20Tho`),
    );
    expect(empty.data).toEqual([]);
    expect(empty.meta).toMatchObject({ page: 1, limit: 20, total: 0, totalPages: 0 });
  });

  it.each(['page=0', 'limit=101', 'sort=createdAt:desc', 'sort=status:asc'])(
    'rejects invalid query %s with 400 VALIDATION',
    async (query) => {
      const res = await fetch(`${origin}/api/v1/catalog/cinemas?${query}`);
      expect(res.status).toBe(400);
      const body = await readJson<ErrorEnvelope>(res);
      expect(body.code).toBe('VALIDATION');
    },
  );

  it('returns 404 CINEMA.NOT_FOUND for draft, inactive, closed, missing and malformed slugs', async () => {
    for (const slug of [
      'draft-cinema',
      'inactive-cinema',
      'closed-cinema',
      'missing-slug',
      '%20alpha-saigon',
      'ALPHA-SAIGON',
      'invalid_slug!',
      'alpha%00',
    ]) {
      const res = await fetch(`${origin}/api/v1/catalog/cinemas/${slug}`);
      expect(res.status).toBe(404);
      const body = await readJson<ErrorEnvelope>(res);
      expect(body.code).toBe('CINEMA.NOT_FOUND');
    }
  });

  it('returns detail with id, slug and active room summaries without layout or operational fields', async () => {
    const res = await fetch(`${origin}/api/v1/catalog/cinemas/beta-hanoi`);
    expect(res.status).toBe(200);

    const body = await readJson<DetailEnvelope>(res);
    expect(body.data).toEqual({
      id: hanoiCinema.id,
      name: 'Beta Hanoi',
      slug: 'beta-hanoi',
      streetAddress: '191 Ba Trieu',
      ward: 'Le Dai Hanh',
      province: 'Ha Noi',
      phone: null,
      rooms: [
        {
          id: '00000000-0000-4000-8000-000000000201',
          name: 'Hall 1 IMAX',
          experiences: ['IMAX'],
          supports3D: true,
        },
      ],
    });
    expect(Object.keys(body.data).sort()).toEqual(
      ['id', 'name', 'slug', 'streetAddress', 'ward', 'province', 'phone', 'rooms'].sort(),
    );
    expect(Object.keys(body.data.rooms[0]!).sort()).toEqual(
      ['id', 'name', 'experiences', 'supports3D'].sort(),
    );
  });

  it('allows an authenticated staff user with single-cinema JWT scope to browse the entire chain', async () => {
    const staffAuthHeader = await new AccessTokenService(testConfig().auth.jwt).issue({
      userId: randomUUID(),
      sessionId: randomUUID(),
      role: 'staff',
      cinemaId: hcmCinema.id,
    });
    const managerHeader = await bearer('manager');

    const listRes = await fetch(`${origin}/api/v1/catalog/cinemas`, {
      headers: { authorization: `Bearer ${staffAuthHeader}` },
    });
    expect(listRes.status).toBe(200);
    const listBody = await readJson<PageEnvelope>(listRes);
    expect(listBody.data.map((c) => c.slug)).toEqual(['alpha-saigon', 'beta-hanoi']);

    // Detail for a cinema outside the staff/manager assigned cinemaId still succeeds with 200.
    const detailRes = await fetch(`${origin}/api/v1/catalog/cinemas/beta-hanoi`, {
      headers: { authorization: managerHeader },
    });
    expect(detailRes.status).toBe(200);
    const detailBody = await readJson<DetailEnvelope>(detailRes);
    expect(detailBody.data.id).toBe(hanoiCinema.id);
  });
});
