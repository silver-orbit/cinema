import type { AdminCinemasController } from '@/modules/cinemas/http/admin-cinemas.controller';
import { adminCinemasRoutes } from '@/modules/cinemas/http/admin-cinemas.routes';
import {
  createCinemaBodySchema,
  listCinemasQuerySchema,
  toCinemaAdminDto,
  updateCinemaBodySchema,
} from '@/modules/cinemas/http/cinemas.dto';
import { can } from '@repo/contracts';
import { describe, expect, it } from 'vitest';

describe('cinemas.dto', () => {
  it('trims create payload, omits status/unknown keys, and validates slug format', () => {
    const parsed = createCinemaBodySchema.parse({
      name: '  CTS Bitexco  ',
      slug: 'cts-bitexco-1',
      streetAddress: '  2 Hai Trieu  ',
      ward: '  Ben Nghe  ',
      province: '  Ho Chi Minh  ',
      phone: '  02839156156  ',
      status: 'active',
      extraId: 'ignored',
    });

    expect(parsed).toEqual({
      name: 'CTS Bitexco',
      slug: 'cts-bitexco-1',
      streetAddress: '2 Hai Trieu',
      ward: 'Ben Nghe',
      province: 'Ho Chi Minh',
      phone: '02839156156',
    });

    expect(
      createCinemaBodySchema.safeParse({
        name: 'CTS',
        slug: 'Invalid_Slug',
        streetAddress: '1 Street',
        ward: 'Ward',
        province: 'Province',
      }).success,
    ).toBe(false);
  });

  it('requires at least one field in updateCinemaBodySchema and allows clearing phone with null', () => {
    expect(updateCinemaBodySchema.safeParse({}).success).toBe(false);
    expect(updateCinemaBodySchema.safeParse({ unknownField: 'x' }).success).toBe(false);

    expect(updateCinemaBodySchema.parse({ phone: null, status: 'active' })).toEqual({
      phone: null,
      status: 'active',
    });
  });

  it('parses listCinemasQuerySchema defaults, filters, and sort fields', () => {
    expect(listCinemasQuerySchema.parse({})).toEqual({
      page: 1,
      limit: 20,
      sort: ['createdAt:desc'],
    });

    expect(
      listCinemasQuerySchema.parse({
        page: '2',
        limit: '10',
        q: '  Nguyen Du  ',
        status: 'active',
        province: '  Ho Chi Minh  ',
        sort: ['province:asc', 'name:desc'],
      }),
    ).toEqual({
      page: 2,
      limit: 10,
      q: 'Nguyen Du',
      status: 'active',
      province: 'Ho Chi Minh',
      sort: ['province:asc', 'name:desc'],
    });

    expect(listCinemasQuerySchema.parse({ sort: 'name:asc' }).sort).toEqual(['name:asc']);

    expect(listCinemasQuerySchema.safeParse({ sort: 'unknown:asc' }).success).toBe(false);
    expect(listCinemasQuerySchema.safeParse({ q: 'bad\0char' }).success).toBe(false);
  });

  it('maps Cinema entity dates to ISO strings and whitelists fields in toCinemaAdminDto', () => {
    const dto = toCinemaAdminDto({
      id: '11111111-1111-4111-8111-111111111111',
      name: 'CTS',
      slug: 'cts',
      streetAddress: '1 Le Duan',
      ward: 'Ben Nghe',
      province: 'Ho Chi Minh',
      phone: null,
      status: 'draft',
      createdAt: new Date('2026-12-16T10:00:00.000Z'),
      updatedAt: new Date('2026-12-16T11:00:00.000Z'),
    });

    expect(dto).toEqual({
      id: '11111111-1111-4111-8111-111111111111',
      name: 'CTS',
      slug: 'cts',
      streetAddress: '1 Le Duan',
      ward: 'Ben Nghe',
      province: 'Ho Chi Minh',
      phone: null,
      status: 'draft',
      createdAt: '2026-12-16T10:00:00.000Z',
      updatedAt: '2026-12-16T11:00:00.000Z',
    });
  });
});

describe('adminCinemasRoutes access control', () => {
  it('restricts write routes to admin (cinemas:manage) and read routes to staff+ (cinemas:read)', () => {
    const [group] = adminCinemasRoutes({} as AdminCinemasController);
    const byOp = new Map(group.routes.map((r) => [r.operationId, r.access]));

    expect(byOp.get('listCinemas')).toEqual({ mode: 'authenticated', permission: 'cinemas:read' });
    expect(byOp.get('getCinema')).toEqual({ mode: 'authenticated', permission: 'cinemas:read' });
    expect(byOp.get('createCinema')).toEqual({
      mode: 'authenticated',
      permission: 'cinemas:manage',
    });
    expect(byOp.get('updateCinema')).toEqual({
      mode: 'authenticated',
      permission: 'cinemas:manage',
    });
    expect(byOp.get('deleteCinema')).toEqual({
      mode: 'authenticated',
      permission: 'cinemas:manage',
    });

    expect(can('admin', 'cinemas:manage')).toBe(true);
    expect(can('manager', 'cinemas:manage')).toBe(false);
    expect(can('staff', 'cinemas:manage')).toBe(false);
    expect(can('customer', 'cinemas:read')).toBe(false);
    expect(can('staff', 'cinemas:read')).toBe(true);
    expect(can('manager', 'cinemas:read')).toBe(true);
  });
});
