import {
  toCinemaPublicDetailDto,
  toCinemaPublicDto,
} from '@/modules/cinemas/http/catalog-cinemas.dto';
import type {
  CatalogCinemaDetail,
  ListCatalogCinemasParams,
} from '@/modules/cinemas/model/catalog-cinemas.model';
import type { CatalogCinemasRepository } from '@/modules/cinemas/model/catalog-cinemas.repository';
import type { Cinema, CinemaStatus } from '@/modules/cinemas/model/cinemas.model';
import type { Room, RoomStatus } from '@/modules/cinemas/model/rooms.model';
import { CatalogCinemasService } from '@/modules/cinemas/services/catalog-cinemas.service';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
type CatalogCinemasReader = Pick<CatalogCinemasRepository, 'list' | 'findBySlug' | 'activeRooms'>;

function makeCinema(overrides: Partial<Cinema> = {}): Cinema {
  const now = new Date('2026-12-17T00:00:00.000Z');
  return {
    id: overrides.id ?? randomUUID(),
    name: overrides.name ?? 'CTS Nguyen Du',
    slug: overrides.slug ?? 'cts-nguyen-du',
    streetAddress: overrides.streetAddress ?? '116 Nguyen Du',
    ward: overrides.ward ?? 'Ben Thanh',
    province: overrides.province ?? 'Ho Chi Minh',
    phone: overrides.phone !== undefined ? overrides.phone : '02838221111',
    status: overrides.status ?? 'active',
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

function makeRoom(cinemaId: string, overrides: Partial<Room> = {}): Room {
  const now = new Date('2026-12-17T00:00:00.000Z');
  return {
    id: overrides.id ?? randomUUID(),
    cinemaId,
    code: overrides.code ?? 'R01',
    name: overrides.name ?? 'Hall 1',
    experiences: overrides.experiences ?? ['STANDARD'],
    supports3D: overrides.supports3D ?? false,
    status: overrides.status ?? 'active',
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

function setup({
  cinemas = [],
  rooms = [],
}: {
  cinemas?: readonly Cinema[];
  rooms?: readonly Room[];
} = {}) {
  let lastQuery: ListCatalogCinemasParams | undefined;

  const activeOnly = () => cinemas.filter((c) => c.status === 'active');

  const repo: CatalogCinemasReader = {
    list: vi.fn(async (query: ListCatalogCinemasParams) => {
      lastQuery = query;
      const needle = query.q?.toLowerCase();
      const matched = activeOnly().filter((c) => {
        if (query.province && c.province !== query.province) return false;
        if (needle) {
          const haystacks = [c.name, c.slug, c.streetAddress, c.ward, c.province];
          if (!haystacks.some((v) => v.toLowerCase().includes(needle))) return false;
        }
        return true;
      });
      const offset = (query.page - 1) * query.limit;
      const items = matched.slice(offset, offset + query.limit).map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        streetAddress: c.streetAddress,
        ward: c.ward,
        province: c.province,
        phone: c.phone,
      }));
      return { items, page: query.page, limit: query.limit, total: matched.length };
    }),
    findBySlug: vi.fn(async (slug: string) => {
      const found = activeOnly().find((c) => c.slug === slug);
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
    }),
    activeRooms: vi.fn(async (cinemaId: string) =>
      rooms
        .filter((r) => r.cinemaId === cinemaId && r.status === 'active')
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
        .map((r) => ({
          id: r.id,
          name: r.name,
          experiences: [...r.experiences],
          supports3D: r.supports3D,
        })),
    ),
  };

  return {
    repo,
    service: new CatalogCinemasService(repo as CatalogCinemasRepository),
    getLastQuery: () => lastQuery,
  };
}

describe('CatalogCinemasService', () => {
  it('lists only active cinemas and defaults sort to name:asc', async () => {
    const active = makeCinema({ slug: 'active-hcm', status: 'active' });
    const draft = makeCinema({ slug: 'draft-hcm', status: 'draft' });
    const inactive = makeCinema({ slug: 'inactive-hcm', status: 'inactive' });
    const closed = makeCinema({ slug: 'closed-hcm', status: 'closed' });
    const { service, getLastQuery } = setup({ cinemas: [active, draft, inactive, closed] });

    const page = await service.list({ page: 1, limit: 20, sort: [] });

    expect(page.items.map((c) => c.slug)).toEqual(['active-hcm']);
    expect(page.total).toBe(1);
    expect(getLastQuery()?.sort).toEqual(['name:asc']);
  });

  it('filters by province and q and returns an empty page when nothing matches', async () => {
    const hcm = makeCinema({
      name: 'CTS Nguyen Du',
      slug: 'cts-nguyen-du',
      province: 'Ho Chi Minh',
      status: 'active',
    });
    const hn = makeCinema({
      name: 'CTS Ba Trieu',
      slug: 'cts-ba-trieu',
      streetAddress: '191 Ba Trieu',
      province: 'Ha Noi',
      status: 'active',
    });
    const { service } = setup({ cinemas: [hcm, hn] });

    const byProvince = await service.list({
      page: 1,
      limit: 20,
      province: 'Ha Noi',
      sort: ['province:asc'],
    });
    expect(byProvince.items.map((c) => c.slug)).toEqual(['cts-ba-trieu']);

    const bySearch = await service.list({
      page: 1,
      limit: 20,
      q: 'nguyen du',
      sort: ['name:asc'],
    });
    expect(bySearch.items.map((c) => c.slug)).toEqual(['cts-nguyen-du']);

    const empty = await service.list({
      page: 1,
      limit: 20,
      province: 'Da Nang',
      sort: ['name:asc'],
    });
    expect(empty).toEqual({ items: [], page: 1, limit: 20, total: 0 });
  });

  it.each<CinemaStatus>(['draft', 'inactive', 'closed'])(
    'rejects %s cinema slug with 404 CINEMA.NOT_FOUND without loading rooms',
    async (status) => {
      const hidden = makeCinema({ slug: `cinema-${status}`, status });
      const { service, repo } = setup({
        cinemas: [hidden],
        rooms: [makeRoom(hidden.id, { status: 'active' })],
      });

      await expect(service.getBySlug(hidden.slug)).rejects.toMatchObject({
        code: 'CINEMA.NOT_FOUND',
      });
      expect(repo.activeRooms).not.toHaveBeenCalled();
    },
  );

  it('rejects unknown slugs with 404 CINEMA.NOT_FOUND', async () => {
    const { service, repo } = setup();

    await expect(service.getBySlug('missing-cinema')).rejects.toMatchObject({
      code: 'CINEMA.NOT_FOUND',
    });
    expect(repo.activeRooms).not.toHaveBeenCalled();
  });

  it('returns active cinema detail with id, slug and only active room summaries', async () => {
    const cinema = makeCinema({ slug: 'cts-landmark', phone: null, status: 'active' });
    const activeImax = makeRoom(cinema.id, {
      code: 'R-IMAX',
      name: 'Hall 1 IMAX',
      experiences: ['IMAX'],
      supports3D: true,
      status: 'active',
    });
    const hiddenStatuses: RoomStatus[] = ['draft', 'inactive', 'closed'];
    const hiddenRooms = hiddenStatuses.map((status, index) =>
      makeRoom(cinema.id, {
        code: `R0${index + 2}`,
        name: `Hidden ${status}`,
        status,
      }),
    );

    const { service } = setup({ cinemas: [cinema], rooms: [activeImax, ...hiddenRooms] });

    const detail = await service.getBySlug('cts-landmark');

    expect(detail).toEqual({
      id: cinema.id,
      name: cinema.name,
      slug: 'cts-landmark',
      streetAddress: cinema.streetAddress,
      ward: cinema.ward,
      province: cinema.province,
      phone: null,
      rooms: [
        {
          id: activeImax.id,
          name: 'Hall 1 IMAX',
          experiences: ['IMAX'],
          supports3D: true,
        },
      ],
    });
  });

  it('whitelists public DTO fields and omits operational properties', () => {
    const cinema = makeCinema({ status: 'active' });
    const room = makeRoom(cinema.id, {
      code: 'INTERNAL-01',
      experiences: ['IMAX', '4DX'],
      supports3D: true,
      status: 'active',
    });

    const cardDto = toCinemaPublicDto(cinema);
    expect(Object.keys(cardDto).sort()).toEqual(
      ['id', 'name', 'slug', 'streetAddress', 'ward', 'province', 'phone'].sort(),
    );
    expect(cardDto).not.toHaveProperty('status');
    expect(cardDto).not.toHaveProperty('createdAt');
    expect(cardDto).not.toHaveProperty('updatedAt');

    const detailInput = {
      ...cinema,
      rooms: [
        {
          ...room,
          sellable: true,
          publishedLayout: { layoutId: randomUUID(), version: 1, seatCount: 100, capacity: 100 },
        },
      ],
    } as unknown as CatalogCinemaDetail;

    const detailDto = toCinemaPublicDetailDto(detailInput);
    expect(Object.keys(detailDto).sort()).toEqual(
      ['id', 'name', 'slug', 'streetAddress', 'ward', 'province', 'phone', 'rooms'].sort(),
    );
    expect(Object.keys(detailDto.rooms[0]!).sort()).toEqual(
      ['id', 'name', 'experiences', 'supports3D'].sort(),
    );
    expect(detailDto.rooms[0]).not.toHaveProperty('code');
    expect(detailDto.rooms[0]).not.toHaveProperty('cinemaId');
    expect(detailDto.rooms[0]).not.toHaveProperty('status');
    expect(detailDto.rooms[0]).not.toHaveProperty('publishedLayout');

    // Mutating the original room array does not mutate the mapped DTO.
    room.experiences.push('STANDARD');
    expect(detailDto.rooms[0]!.experiences).toEqual(['IMAX', '4DX']);
  });
});
