import type { AdminCinemasController } from '@/modules/cinemas/http/admin-cinemas.controller';
import { adminCinemasRoutes } from '@/modules/cinemas/http/admin-cinemas.routes';
import type { AdminRoomsController } from '@/modules/cinemas/http/admin-rooms.controller';
import { adminRoomsRoutes } from '@/modules/cinemas/http/admin-rooms.routes';
import {
  createRoomBodySchema,
  listRoomsQuerySchema,
  toRoomDto,
  updateRoomBodySchema,
} from '@/modules/cinemas/http/rooms.dto';
import { can } from '@repo/contracts';
import { describe, expect, it } from 'vitest';

describe('rooms.dto', () => {
  it('trims create payload, applies defaults, strips cinemaId/status, and rejects duplicate experiences', () => {
    const parsed = createRoomBodySchema.parse({
      code: '  p01  ',
      name: '  Room 1  ',
      status: 'active',
      cinemaId: '11111111-1111-4111-8111-111111111111',
    });

    expect(parsed).toEqual({
      code: 'p01',
      name: 'Room 1',
      experiences: ['STANDARD'],
      supports3D: false,
    });

    expect(
      createRoomBodySchema.safeParse({
        code: 'P01',
        name: 'Room 1',
        experiences: [],
      }).success,
    ).toBe(false);

    expect(
      createRoomBodySchema.safeParse({
        code: 'P01',
        name: 'Room 1',
        experiences: ['IMAX', 'IMAX'],
      }).success,
    ).toBe(false);
  });

  it('requires at least one field in updateRoomBodySchema and drops cinemaId', () => {
    expect(updateRoomBodySchema.safeParse({}).success).toBe(false);
    expect(
      updateRoomBodySchema.safeParse({ cinemaId: '11111111-1111-4111-8111-111111111111' }).success,
    ).toBe(false);

    expect(
      updateRoomBodySchema.parse({
        name: '  IMAX Hall  ',
        cinemaId: '11111111-1111-4111-8111-111111111111',
        status: 'active',
      }),
    ).toEqual({
      name: 'IMAX Hall',
      status: 'active',
    });
  });

  it('parses listRoomsQuerySchema defaults, filters, boolean supports3D, and sort fields', () => {
    expect(listRoomsQuerySchema.parse({})).toEqual({
      page: 1,
      limit: 20,
      sort: ['createdAt:desc'],
    });

    expect(
      listRoomsQuerySchema.parse({
        page: '2',
        limit: '15',
        q: '  IMAX  ',
        status: 'active',
        experience: 'IMAX',
        supports3D: 'true',
        sort: ['code:asc', 'name:desc'],
      }),
    ).toEqual({
      page: 2,
      limit: 15,
      q: 'IMAX',
      status: 'active',
      experience: 'IMAX',
      supports3D: true,
      sort: ['code:asc', 'name:desc'],
    });

    expect(listRoomsQuerySchema.parse({ supports3D: 'false' }).supports3D).toBe(false);
    expect(listRoomsQuerySchema.safeParse({ sort: 'unknown:asc' }).success).toBe(false);
    expect(listRoomsQuerySchema.safeParse({ q: 'bad\0char' }).success).toBe(false);
  });

  it('maps RoomDetails dates to ISO strings and whitelists fields in toRoomDto', () => {
    const dto = toRoomDto({
      id: '11111111-1111-4111-8111-111111111111',
      cinemaId: '22222222-2222-4222-8222-222222222222',
      code: 'P01',
      name: 'Hall 1',
      experiences: ['STANDARD', 'IMAX'],
      supports3D: true,
      status: 'active',
      sellable: true,
      publishedLayout: {
        layoutId: '33333333-3333-4333-8333-333333333333',
        version: 2,
        seatCount: 120,
        capacity: 130,
      },
      createdAt: new Date('2026-12-16T10:00:00.000Z'),
      updatedAt: new Date('2026-12-16T11:00:00.000Z'),
    });

    expect(dto).toEqual({
      id: '11111111-1111-4111-8111-111111111111',
      cinemaId: '22222222-2222-4222-8222-222222222222',
      code: 'P01',
      name: 'Hall 1',
      experiences: ['STANDARD', 'IMAX'],
      supports3D: true,
      status: 'active',
      sellable: true,
      publishedLayout: {
        layoutId: '33333333-3333-4333-8333-333333333333',
        version: 2,
        seatCount: 120,
        capacity: 130,
      },
      createdAt: '2026-12-16T10:00:00.000Z',
      updatedAt: '2026-12-16T11:00:00.000Z',
    });
  });
});

describe('adminRoomsRoutes access control', () => {
  it('restricts write routes to admin (rooms:manage) and read routes to staff+ (rooms:read)', () => {
    const groups = [
      ...adminRoomsRoutes({} as AdminRoomsController),
      ...adminCinemasRoutes({} as AdminCinemasController),
    ];
    const byOp = new Map(groups.flatMap((g) => g.routes).map((r) => [r.operationId, r.access]));

    expect(byOp.get('listRooms')).toEqual({ mode: 'authenticated', permission: 'rooms:read' });
    expect(byOp.get('getRoom')).toEqual({ mode: 'authenticated', permission: 'rooms:read' });
    expect(byOp.get('createRoom')).toEqual({ mode: 'authenticated', permission: 'rooms:manage' });
    expect(byOp.get('updateRoom')).toEqual({ mode: 'authenticated', permission: 'rooms:manage' });
    expect(byOp.get('deleteRoom')).toEqual({ mode: 'authenticated', permission: 'rooms:manage' });

    expect(can('admin', 'rooms:manage')).toBe(true);
    expect(can('manager', 'rooms:manage')).toBe(false);
    expect(can('staff', 'rooms:manage')).toBe(false);
    expect(can('customer', 'rooms:read')).toBe(false);
    expect(can('staff', 'rooms:read')).toBe(true);
    expect(can('manager', 'rooms:read')).toBe(true);
  });
});
