import type { AdminSeatTypesController } from '@/modules/cinemas/http/admin-seat-types.controller';
import { adminSeatTypesRoutes } from '@/modules/cinemas/http/admin-seat-types.routes';
import {
  createSeatTypeBodySchema,
  listSeatTypesQuerySchema,
  seatTypeParamsSchema,
  toSeatTypeDto,
  updateSeatTypeBodySchema,
} from '@/modules/cinemas/http/seat-types.dto';
import { can } from '@repo/contracts';
import { describe, expect, it } from 'vitest';

describe('seat-types.dto', () => {
  it('normalizes code to upper case and keeps width and maxOccupancy independent on create', () => {
    const parsed = createSeatTypeBodySchema.parse({
      code: '  sofa_vip  ',
      name: '  Sofa VIP  ',
      width: 3,
      maxOccupancy: 2,
    });

    expect(parsed).toEqual({
      code: 'SOFA_VIP',
      name: 'Sofa VIP',
      width: 3,
      maxOccupancy: 2,
    });
  });

  it.each([0, -1, 1.5, 5])(
    'rejects invalid integer dimension/occupancy %s on create and update',
    (invalid) => {
      expect(
        createSeatTypeBodySchema.safeParse({
          code: 'SOFA',
          name: 'Sofa',
          width: invalid,
          maxOccupancy: 1,
        }).success,
      ).toBe(false);

      expect(
        createSeatTypeBodySchema.safeParse({
          code: 'SOFA',
          name: 'Sofa',
          width: 1,
          maxOccupancy: invalid,
        }).success,
      ).toBe(false);

      expect(updateSeatTypeBodySchema.safeParse({ width: invalid }).success).toBe(false);
      expect(updateSeatTypeBodySchema.safeParse({ maxOccupancy: invalid }).success).toBe(false);
    },
  );

  it.each(['', '1BAD', 'BAD-CODE', 'A'.repeat(33)])('rejects invalid seat type code %j', (code) => {
    expect(seatTypeParamsSchema.safeParse({ code }).success).toBe(false);
    expect(
      createSeatTypeBodySchema.safeParse({
        code,
        name: 'Test',
        width: 1,
        maxOccupancy: 1,
      }).success,
    ).toBe(false);
  });

  it('strips code on update so code stays immutable and requires at least one editable field', () => {
    expect(updateSeatTypeBodySchema.safeParse({}).success).toBe(false);
    expect(updateSeatTypeBodySchema.safeParse({ code: 'NEW_CODE' }).success).toBe(false);

    expect(
      updateSeatTypeBodySchema.parse({
        code: 'IMMUTABLE_ATTEMPT',
        name: '  Ghế VIP Mới  ',
      }),
    ).toEqual({ name: 'Ghế VIP Mới' });
  });

  it('parses listSeatTypesQuerySchema defaults, filters, and sort fields', () => {
    expect(listSeatTypesQuerySchema.parse({})).toEqual({
      page: 1,
      limit: 20,
      sort: ['code:asc'],
    });

    expect(
      listSeatTypesQuerySchema.parse({
        page: '2',
        limit: '10',
        q: '  vip  ',
        width: '2',
        maxOccupancy: '2',
        sort: ['width:desc', 'name:asc'],
      }),
    ).toEqual({
      page: 2,
      limit: 10,
      q: 'vip',
      width: 2,
      maxOccupancy: 2,
      sort: ['width:desc', 'name:asc'],
    });

    expect(listSeatTypesQuerySchema.safeParse({ width: '0' }).success).toBe(false);
    expect(listSeatTypesQuerySchema.safeParse({ maxOccupancy: '5' }).success).toBe(false);
    expect(listSeatTypesQuerySchema.safeParse({ sort: 'unknown:asc' }).success).toBe(false);
    expect(listSeatTypesQuerySchema.safeParse({ q: 'bad\0char' }).success).toBe(false);
  });

  it('maps SeatType entity dates to ISO strings and whitelists fields in toSeatTypeDto', () => {
    const dto = toSeatTypeDto({
      code: 'COUPLE',
      name: 'Ghế đôi',
      width: 2,
      maxOccupancy: 2,
      createdAt: new Date('2026-12-16T10:00:00.000Z'),
      updatedAt: new Date('2026-12-16T11:00:00.000Z'),
    });

    expect(dto).toEqual({
      code: 'COUPLE',
      name: 'Ghế đôi',
      width: 2,
      maxOccupancy: 2,
      createdAt: '2026-12-16T10:00:00.000Z',
      updatedAt: '2026-12-16T11:00:00.000Z',
    });
  });
});

describe('adminSeatTypesRoutes access control', () => {
  it('restricts write routes to admin (seat-types:manage) and read route to staff+ (seat-types:read)', () => {
    const group = adminSeatTypesRoutes({} as AdminSeatTypesController);
    const byOp = new Map(group.routes.map((r) => [r.operationId, r.access]));

    expect(byOp.get('listSeatTypes')).toEqual({
      mode: 'authenticated',
      permission: 'seat-types:read',
    });
    expect(byOp.get('createSeatType')).toEqual({
      mode: 'authenticated',
      permission: 'seat-types:manage',
    });
    expect(byOp.get('updateSeatType')).toEqual({
      mode: 'authenticated',
      permission: 'seat-types:manage',
    });
    expect(byOp.get('deleteSeatType')).toEqual({
      mode: 'authenticated',
      permission: 'seat-types:manage',
    });

    expect(can('admin', 'seat-types:manage')).toBe(true);
    expect(can('manager', 'seat-types:manage')).toBe(false);
    expect(can('staff', 'seat-types:manage')).toBe(false);
    expect(can('customer', 'seat-types:read')).toBe(false);
    expect(can('staff', 'seat-types:read')).toBe(true);
    expect(can('manager', 'seat-types:read')).toBe(true);
  });
});
