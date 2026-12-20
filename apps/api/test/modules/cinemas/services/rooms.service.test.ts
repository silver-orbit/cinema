import type { AuthContext } from '@/common/auth';
import type { AuditContext, NewAuditLog } from '@/modules/audit-logs';
import type { Cinema } from '@/modules/cinemas/model/cinemas.model';
import type { CinemasRepository } from '@/modules/cinemas/model/cinemas.repository';
import type { PublishedLayout } from '@/modules/cinemas/model/layout.model';
import type { LayoutRepository } from '@/modules/cinemas/model/layout.repository';
import type {
  ListRoomsParams,
  NewRoom,
  Room,
  RoomStatus,
} from '@/modules/cinemas/model/rooms.model';
import type { RoomsRepository } from '@/modules/cinemas/model/rooms.repository';
import type { RoomShowtimeUsage } from '@/modules/cinemas/services/cinemas.ports';
import { RoomsService } from '@/modules/cinemas/services/rooms.service';
import type { ShowtimeUsage } from '@/modules/showtimes';
import { ForbiddenException } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import { transactionRepo } from '@test/support/fakes/transaction';
import type { Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

const fakeTrx = { __fakeTrx: true } as unknown as Knex.Transaction;
const fakeDb = {
  transaction: <T>(work: (trx: Knex.Transaction) => Promise<T>) => work(fakeTrx),
} as unknown as Db;

const actor: AuditContext = {
  actorId: '00000000-0000-4000-8000-000000000001',
  ipAddress: '203.0.113.10',
  requestId: 'req-room-test',
};

function makeAuth(role: AuthContext['role'], cinemaId?: string): AuthContext {
  return {
    userId: actor.actorId,
    sessionId: randomUUID(),
    role,
    cinemaId,
  };
}

function makeCinema(overrides: Partial<Cinema> = {}): Cinema {
  const now = new Date('2026-12-16T00:00:00.000Z');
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
  const now = new Date('2026-12-16T00:00:00.000Z');
  return {
    id: overrides.id ?? randomUUID(),
    cinemaId,
    code: overrides.code ?? 'P01',
    name: overrides.name ?? 'Room 01',
    experiences: overrides.experiences ?? ['STANDARD'],
    supports3D: overrides.supports3D ?? false,
    status: overrides.status ?? 'draft',
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

function pgError(code: string, constraint: string): Error & { code: string; constraint: string } {
  return Object.assign(new Error(`${code}: ${constraint}`), { code, constraint });
}

function setup({
  cinemas = [],
  rooms = [],
  publishedLayouts = new Map<string, PublishedLayout>(),
  usages = new Map<string, ShowtimeUsage>(),
  deleteConstraint,
}: {
  cinemas?: readonly Cinema[];
  rooms?: readonly Room[];
  publishedLayouts?: Map<string, PublishedLayout>;
  usages?: Map<string, ShowtimeUsage>;
  deleteConstraint?: string;
} = {}) {
  const cinemaRows = new Map<string, Cinema>(cinemas.map((c) => [c.id, { ...c }]));
  const roomRows = new Map<string, Room>(rooms.map((r) => [r.id, { ...r }]));

  const cinemasRepo: Pick<CinemasRepository, 'findById' | 'lockById'> = {
    async findById(id) {
      const found = cinemaRows.get(id);
      return found && { ...found };
    },
    async lockById(id) {
      const found = cinemaRows.get(id);
      return found && { ...found };
    },
  };

  const roomsRepo: Pick<
    RoomsRepository,
    'findById' | 'lockById' | 'listByCinema' | 'create' | 'update' | 'delete'
  > = {
    async findById(id) {
      const found = roomRows.get(id);
      return found && { ...found, experiences: [...found.experiences] };
    },
    async lockById(id) {
      const found = roomRows.get(id);
      return found && { ...found, experiences: [...found.experiences] };
    },
    async listByCinema(query: ListRoomsParams) {
      const items = [...roomRows.values()].filter((r) => r.cinemaId === query.cinemaId);
      return { items, page: query.page, limit: query.limit, total: items.length };
    },
    async create(cinemaId, input: NewRoom) {
      for (const existing of roomRows.values()) {
        if (
          existing.cinemaId === cinemaId &&
          existing.status !== 'closed' &&
          existing.code === input.code
        ) {
          throw pgError('23505', 'rooms_open_code_idx');
        }
      }
      const created = makeRoom(cinemaId, {
        ...input,
        experiences: [...input.experiences],
        status: 'draft',
      });
      roomRows.set(created.id, created);
      return { ...created, experiences: [...created.experiences] };
    },
    async update(id, changes) {
      const current = roomRows.get(id)!;
      const nextCode = changes.code ?? current.code;
      const nextStatus = changes.status ?? current.status;
      if (nextStatus !== 'closed') {
        for (const existing of roomRows.values()) {
          if (
            existing.id !== id &&
            existing.cinemaId === current.cinemaId &&
            existing.status !== 'closed' &&
            existing.code === nextCode
          ) {
            throw pgError('23505', 'rooms_open_code_idx');
          }
        }
      }
      const updated: Room = {
        ...current,
        ...(changes.code !== undefined ? { code: changes.code } : {}),
        ...(changes.name !== undefined ? { name: changes.name } : {}),
        ...(changes.experiences !== undefined ? { experiences: [...changes.experiences] } : {}),
        ...(changes.supports3D !== undefined ? { supports3D: changes.supports3D } : {}),
        ...(changes.status !== undefined ? { status: changes.status } : {}),
        updatedAt: new Date('2026-12-16T01:00:00.000Z'),
      };
      roomRows.set(id, updated);
      return { ...updated, experiences: [...updated.experiences] };
    },
    async delete(id) {
      if (deleteConstraint) throw pgError('23503', deleteConstraint);
      roomRows.delete(id);
    },
  };

  const layouts = {
    findPublishedByRoomIds: vi.fn(async (roomIds: readonly string[]) => {
      const map = new Map<string, PublishedLayout>();
      for (const id of roomIds) {
        const found = publishedLayouts.get(id);
        if (found) map.set(id, found);
      }
      return map;
    }),
  };

  const showtimeUsage: RoomShowtimeUsage = {
    async scheduledVersionIds(_trx, id) {
      const usage = usages.get(id);
      return usage?.hasRunning || usage?.hasUpcoming ? ['imax-3d'] : [];
    },
    async byRoomIds(_trx, ids) {
      const result = new Map<string, ShowtimeUsage>();
      for (const id of ids) {
        const usage = usages.get(id);
        if (usage) result.set(id, usage);
      }
      return result;
    },
  };

  const recordedAudits: NewAuditLog[] = [];
  const audit = {
    record: vi.fn(async (_trx: Knex.Transaction, log: NewAuditLog) => {
      recordedAudits.push(log);
    }),
  };

  const service = new RoomsService(
    fakeDb,
    transactionRepo(fakeTrx, roomsRepo, ['listByCinema', 'findById']) as unknown as RoomsRepository,
    transactionRepo(fakeTrx, cinemasRepo, ['findById']) as unknown as CinemasRepository,
    transactionRepo(fakeTrx, layouts, ['findPublishedByRoomIds']) as unknown as LayoutRepository,
    showtimeUsage,
    {
      async findVersions() {
        return new Map([['imax-3d', { experience: 'IMAX', dimension: '3D' } as const]]);
      },
    },
    audit,
  );

  return { roomRows, layouts, audit, recordedAudits, service };
}

describe('RoomsService', () => {
  const admin = makeAuth('admin');

  it('creates a draft room with uppercased code and records room.create audit', async () => {
    const cinema = makeCinema();
    const { service, recordedAudits } = setup({ cinemas: [cinema] });

    const created = await service.create(
      cinema.id,
      {
        code: '  imax-01  ',
        name: 'IMAX Hall',
        experiences: ['STANDARD', 'IMAX'],
        supports3D: true,
      },
      { auth: admin, actor },
    );

    expect(created).toMatchObject({
      cinemaId: cinema.id,
      code: 'IMAX-01',
      name: 'IMAX Hall',
      experiences: ['STANDARD', 'IMAX'],
      supports3D: true,
      status: 'draft',
      sellable: false,
      publishedLayout: null,
    });
    expect(recordedAudits).toEqual([
      expect.objectContaining({
        actorId: actor.actorId,
        cinemaId: cinema.id,
        action: 'room.create',
        targetType: 'room',
        targetId: created.id,
      }),
    ]);
  });

  it('rejects duplicate code among non-closed rooms in the same cinema (409), while allowing same code in another cinema or when previous room is closed', async () => {
    const cinemaA = makeCinema();
    const cinemaB = makeCinema();
    const openRoom = makeRoom(cinemaA.id, { code: 'P01', status: 'active' });
    const otherRoom = makeRoom(cinemaA.id, { code: 'P02', status: 'draft' });
    const closedRoom = makeRoom(cinemaA.id, { code: 'P99', status: 'closed' });
    const { service } = setup({
      cinemas: [cinemaA, cinemaB],
      rooms: [openRoom, otherRoom, closedRoom],
    });

    await expect(
      service.create(
        cinemaA.id,
        { code: 'p01', name: 'Dup', experiences: ['STANDARD'], supports3D: false },
        { auth: admin, actor },
      ),
    ).rejects.toMatchObject({
      code: 'ROOM.CODE_TAKEN',
      details: [expect.objectContaining({ field: 'code' })],
    });

    await expect(
      service.update(otherRoom.id, { code: 'p01' }, { auth: admin, actor }),
    ).rejects.toMatchObject({
      code: 'ROOM.CODE_TAKEN',
      details: [expect.objectContaining({ field: 'code' })],
    });

    // Different cinema with same code is valid
    const inCinemaB = await service.create(
      cinemaB.id,
      { code: 'p01', name: 'Hall 1', experiences: ['STANDARD'], supports3D: false },
      { auth: admin, actor },
    );
    expect(inCinemaB.code).toBe('P01');

    // Reusing code of a closed room in the same cinema is valid
    const reused = await service.create(
      cinemaA.id,
      { code: 'p99', name: 'Rebuilt Hall', experiences: ['STANDARD'], supports3D: false },
      { auth: admin, actor },
    );
    expect(reused.code).toBe('P99');
  });

  it('distinguishes missing published layout vs 0 active seats on activation, and computes sellable from both cinema and room status', async () => {
    const activeCinema = makeCinema({ status: 'active' });
    const inactiveCinema = makeCinema({ status: 'inactive' });
    const noLayoutRoom = makeRoom(activeCinema.id, { code: 'P01', status: 'draft' });
    const emptyLayoutRoom = makeRoom(activeCinema.id, { code: 'P02', status: 'draft' });
    const readyRoom = makeRoom(activeCinema.id, { code: 'P03', status: 'draft' });
    const inactiveCinemaRoom = makeRoom(inactiveCinema.id, { code: 'P01', status: 'draft' });

    const publishedLayouts = new Map<string, PublishedLayout>([
      [emptyLayoutRoom.id, { layoutId: randomUUID(), version: 1, seatCount: 0, capacity: 0 }],
      [readyRoom.id, { layoutId: randomUUID(), version: 1, seatCount: 50, capacity: 54 }],
      [inactiveCinemaRoom.id, { layoutId: randomUUID(), version: 1, seatCount: 30, capacity: 30 }],
    ]);

    const { service } = setup({
      cinemas: [activeCinema, inactiveCinema],
      rooms: [noLayoutRoom, emptyLayoutRoom, readyRoom, inactiveCinemaRoom],
      publishedLayouts,
    });

    await expect(
      service.update(noLayoutRoom.id, { status: 'active' }, { auth: admin, actor }),
    ).rejects.toMatchObject({
      code: 'ROOM.NO_PUBLISHED_LAYOUT',
    });

    await expect(
      service.update(emptyLayoutRoom.id, { status: 'active' }, { auth: admin, actor }),
    ).rejects.toMatchObject({
      code: 'ROOM.EMPTY_LAYOUT',
    });

    const activatedSellable = await service.update(
      readyRoom.id,
      { status: 'active' },
      { auth: admin, actor },
    );
    expect(activatedSellable.status).toBe('active');
    expect(activatedSellable.sellable).toBe(true);
    expect(activatedSellable.publishedLayout?.seatCount).toBe(50);

    const activatedNotSellable = await service.update(
      inactiveCinemaRoom.id,
      { status: 'active' },
      { auth: admin, actor },
    );
    expect(activatedNotSellable.status).toBe('active');
    expect(activatedNotSellable.sellable).toBe(false);
  });

  it('blocks deactivating, closing, or narrowing capabilities when running or upcoming screenings exist (409 ROOM.SCHEDULED)', async () => {
    const cinema = makeCinema({ status: 'active' });
    const activeRoom = makeRoom(cinema.id, {
      code: 'P01',
      status: 'active',
      experiences: ['STANDARD', 'IMAX'],
      supports3D: true,
    });
    const inactiveRoom = makeRoom(cinema.id, { code: 'P02', status: 'inactive' });
    const usages = new Map<string, ShowtimeUsage>([
      [activeRoom.id, { hasHistory: false, hasRunning: false, hasUpcoming: true }],
      [inactiveRoom.id, { hasHistory: false, hasRunning: true, hasUpcoming: false }],
    ]);

    const { service, audit } = setup({
      cinemas: [cinema],
      rooms: [activeRoom, inactiveRoom],
      usages,
    });

    await expect(
      service.update(activeRoom.id, { status: 'inactive' }, { auth: admin, actor }),
    ).rejects.toMatchObject({ code: 'ROOM.SCHEDULED' });

    await expect(
      service.update(inactiveRoom.id, { status: 'closed' }, { auth: admin, actor }),
    ).rejects.toMatchObject({ code: 'ROOM.SCHEDULED' });

    await expect(
      service.update(activeRoom.id, { experiences: ['STANDARD'] }, { auth: admin, actor }),
    ).rejects.toMatchObject({ code: 'ROOM.SCHEDULED' });

    await expect(
      service.update(activeRoom.id, { supports3D: false }, { auth: admin, actor }),
    ).rejects.toMatchObject({ code: 'ROOM.SCHEDULED' });

    expect(audit.record).not.toHaveBeenCalled();

    // Expanding capabilities or renaming with upcoming screenings is allowed
    const expanded = await service.update(
      activeRoom.id,
      { name: 'IMAX & 4DX', experiences: ['STANDARD', 'IMAX', '4DX'] },
      { auth: admin, actor },
    );
    expect(expanded.experiences).toEqual(['STANDARD', 'IMAX', '4DX']);
  });

  it('allows deactivating or narrowing capabilities when only past/historical screenings exist and records audits', async () => {
    const cinema = makeCinema({ status: 'active' });
    const activeRoom = makeRoom(cinema.id, {
      status: 'active',
      experiences: ['STANDARD', 'IMAX'],
      supports3D: true,
    });
    const usages = new Map<string, ShowtimeUsage>([
      [activeRoom.id, { hasHistory: true, hasRunning: false, hasUpcoming: false }],
    ]);
    const { service, recordedAudits } = setup({
      cinemas: [cinema],
      rooms: [activeRoom],
      usages,
    });

    const updated = await service.update(
      activeRoom.id,
      { experiences: ['STANDARD'], supports3D: false, status: 'inactive' },
      { auth: admin, actor },
    );

    expect(updated.status).toBe('inactive');
    expect(updated.sellable).toBe(false);
    expect(recordedAudits).toEqual([
      expect.objectContaining({
        action: 'room.update',
        targetId: activeRoom.id,
        changes: {
          experiences: [['STANDARD', 'IMAX'], ['STANDARD']],
          supports3D: [true, false],
        },
      }),
      expect.objectContaining({
        action: 'room.status_change',
        targetId: activeRoom.id,
        changes: { status: ['active', 'inactive'] },
      }),
    ]);
  });

  it('rejects modifications when either the cinema or room is closed (422 ROOM.CLOSED)', async () => {
    const closedCinema = makeCinema({ status: 'closed' });
    const draftInClosedCinema = makeRoom(closedCinema.id, { status: 'draft' });
    const openCinema = makeCinema({ status: 'active' });
    const closedRoom = makeRoom(openCinema.id, { status: 'closed' });
    const { service } = setup({
      cinemas: [closedCinema, openCinema],
      rooms: [draftInClosedCinema, closedRoom],
    });

    await expect(
      service.create(
        closedCinema.id,
        { code: 'P02', name: 'New', experiences: ['STANDARD'], supports3D: false },
        { auth: admin, actor },
      ),
    ).rejects.toMatchObject({ code: 'ROOM.CLOSED' });

    await expect(
      service.update(draftInClosedCinema.id, { name: 'Edit' }, { auth: admin, actor }),
    ).rejects.toMatchObject({ code: 'ROOM.CLOSED' });

    await expect(
      service.delete(draftInClosedCinema.id, { auth: admin, actor }),
    ).rejects.toMatchObject({
      code: 'ROOM.CLOSED',
    });

    await expect(
      service.update(closedRoom.id, { name: 'Reopen' }, { auth: admin, actor }),
    ).rejects.toMatchObject({ code: 'ROOM.CLOSED' });
  });

  it.each<RoomStatus>(['active', 'inactive', 'closed'])(
    'refuses to delete a %s room with 422 ROOM.NOT_DRAFT',
    async (status) => {
      const cinema = makeCinema();
      const room = makeRoom(cinema.id, { status });
      const { service, audit } = setup({ cinemas: [cinema], rooms: [room] });

      await expect(service.delete(room.id, { auth: admin, actor })).rejects.toMatchObject({
        code: 'ROOM.NOT_DRAFT',
      });
      expect(audit.record).not.toHaveBeenCalled();
    },
  );

  it.each(['room_layouts_room_id_fkey', 'showtimes_room_id_cinema_id_fkey'])(
    'maps %s foreign key violation on delete to 409 ROOM.IN_USE',
    async (constraint) => {
      const cinema = makeCinema();
      const draft = makeRoom(cinema.id, { status: 'draft' });
      const { service, audit } = setup({
        cinemas: [cinema],
        rooms: [draft],
        deleteConstraint: constraint,
      });

      await expect(service.delete(draft.id, { auth: admin, actor })).rejects.toMatchObject({
        code: 'ROOM.IN_USE',
      });
      expect(audit.record).not.toHaveBeenCalled();
    },
  );

  it('blocks deleting a draft room with historical screenings (409 ROOM.IN_USE) and deletes unreferenced draft rooms', async () => {
    const cinema = makeCinema();
    const referenced = makeRoom(cinema.id, { code: 'P01', status: 'draft' });
    const clean = makeRoom(cinema.id, { code: 'P02', status: 'draft' });
    const usages = new Map<string, ShowtimeUsage>([
      [referenced.id, { hasHistory: true, hasRunning: false, hasUpcoming: false }],
    ]);
    const { service, roomRows, recordedAudits } = setup({
      cinemas: [cinema],
      rooms: [referenced, clean],
      usages,
    });

    await expect(service.delete(referenced.id, { auth: admin, actor })).rejects.toMatchObject({
      code: 'ROOM.IN_USE',
    });

    await service.delete(clean.id, { auth: admin, actor });
    expect(roomRows.has(clean.id)).toBe(false);
    expect(recordedAudits).toEqual([
      expect.objectContaining({
        cinemaId: cinema.id,
        action: 'room.delete',
        targetType: 'room',
        targetId: clean.id,
      }),
    ]);
  });

  it('reads published layouts in a single batch on list and enforces cinema scope (404 outside scope)', async () => {
    const assigned = makeCinema({ status: 'active' });
    const other = makeCinema({ status: 'active' });
    const room1 = makeRoom(assigned.id, { code: 'P01', status: 'active' });
    const room2 = makeRoom(assigned.id, { code: 'P02', status: 'draft' });
    const otherRoom = makeRoom(other.id, { code: 'P01', status: 'active' });
    const layout1: PublishedLayout = {
      layoutId: randomUUID(),
      version: 1,
      seatCount: 80,
      capacity: 84,
    };

    const { service, layouts } = setup({
      cinemas: [assigned, other],
      rooms: [room1, room2, otherRoom],
      publishedLayouts: new Map([[room1.id, layout1]]),
    });

    const staff = makeAuth('staff', assigned.id);
    const page = await service.list(
      assigned.id,
      { page: 1, limit: 20, sort: ['createdAt:desc'] },
      staff,
    );

    expect(layouts.findPublishedByRoomIds).toHaveBeenCalledTimes(1);
    expect(layouts.findPublishedByRoomIds).toHaveBeenCalledWith([room1.id, room2.id]);
    expect(page.items).toEqual([
      expect.objectContaining({ id: room1.id, sellable: true, publishedLayout: layout1 }),
      expect.objectContaining({ id: room2.id, sellable: false, publishedLayout: null }),
    ]);

    await expect(
      service.list(other.id, { page: 1, limit: 20, sort: ['createdAt:desc'] }, staff),
    ).rejects.toMatchObject({ code: 'ROOM.NOT_FOUND' });

    await expect(service.get(otherRoom.id, staff)).rejects.toMatchObject({
      code: 'ROOM.NOT_FOUND',
    });

    const customer = makeAuth('customer');
    await expect(
      service.list(assigned.id, { page: 1, limit: 20, sort: ['createdAt:desc'] }, customer),
    ).rejects.toThrow(ForbiddenException);
  });
});
