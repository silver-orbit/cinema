import { randomUUID } from 'node:crypto';
import { ForbiddenException, UnauthorizedException } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/common/auth';
import type { AuditContext, NewAuditLog } from '@/modules/audit-logs';
import {
  copyBody,
  listLayoutsQuery,
  toLayoutDto,
  toLayoutSummaryDto,
} from '@/modules/cinemas/http/layout.dto';
import { layoutRoutes, roomLayoutRoutes } from '@/modules/cinemas/http/layout.routes';
import type { LayoutController } from '@/modules/cinemas/http/layout.controller';
import type { Cinema } from '@/modules/cinemas/model/cinemas.model';
import type { CinemasRepository } from '@/modules/cinemas/model/cinemas.repository';
import type {
  DraftInput,
  LabelledSeat,
  Layout,
  LayoutSeat,
  LayoutStatus,
  LayoutSummary,
  ListLayoutsParams,
  RoomLayout,
} from '@/modules/cinemas/model/layout.model';
import type { LayoutRepository } from '@/modules/cinemas/model/layout.repository';
import type { Room } from '@/modules/cinemas/model/rooms.model';
import type { RoomsRepository } from '@/modules/cinemas/model/rooms.repository';
import type { SeatType } from '@/modules/cinemas/model/seat-types.model';
import type { SeatTypesRepository } from '@/modules/cinemas/model/seat-types.repository';
import { LayoutService } from '@/modules/cinemas/services/layout.service';

const fakeTrx = { __fakeTrx: true } as unknown as Knex.Transaction;
const fakeDb = {
  transaction: <T>(work: (trx: Knex.Transaction) => Promise<T>) => work(fakeTrx),
} as unknown as Db;

const actor: AuditContext = {
  actorId: '00000000-0000-4000-8000-000000000001',
  ipAddress: '203.0.113.10',
  requestId: 'req-layout-test',
};

const DEFAULT_SEAT_TYPES: readonly Pick<SeatType, 'code' | 'width' | 'maxOccupancy'>[] = [
  { code: 'STANDARD', width: 1, maxOccupancy: 1 },
  { code: 'VIP', width: 1, maxOccupancy: 1 },
  { code: 'COUPLE', width: 2, maxOccupancy: 2 },
];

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
    status: overrides.status ?? 'active',
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

type StoredLayout = {
  header: RoomLayout;
  seats: LayoutSeat[];
};

function makeStoredLayout(
  roomId: string,
  version: number,
  status: LayoutStatus,
  seats: Array<
    Pick<LayoutSeat, 'x' | 'y' | 'seatTypeCode' | 'rowLabel' | 'columnNumber'> & {
      id?: string;
      status?: LayoutSeat['status'];
    }
  >,
  overrides: Partial<Pick<RoomLayout, 'id' | 'gridRows' | 'gridCols' | 'publishedAt'>> = {},
): StoredLayout {
  const createdAt = new Date(Date.UTC(2026, 11, 16, 0, version, 0));
  const publishedAt =
    status === 'draft'
      ? null
      : (overrides.publishedAt ?? new Date(Date.UTC(2026, 11, 16, 1, version, 0)));
  const typeMap = new Map(DEFAULT_SEAT_TYPES.map((t) => [t.code, t]));
  return {
    header: {
      id: overrides.id ?? randomUUID(),
      roomId,
      version,
      gridRows: overrides.gridRows ?? 5,
      gridCols: overrides.gridCols ?? 8,
      status,
      publishedAt,
      createdAt,
      updatedAt: createdAt,
    },
    seats: seats.map((s) => {
      const st = typeMap.get(s.seatTypeCode) ?? { width: 1, maxOccupancy: 1 };
      return {
        id: s.id ?? randomUUID(),
        x: s.x,
        y: s.y,
        seatTypeCode: s.seatTypeCode,
        rowLabel: s.rowLabel,
        columnNumber: s.columnNumber,
        status: s.status ?? 'active',
        width: st.width,
        maxOccupancy: st.maxOccupancy,
      };
    }),
  };
}

function pgError(code: string, constraint: string): Error & { code: string; constraint: string } {
  return Object.assign(new Error(`${code}: ${constraint}`), { code, constraint });
}

function setup({
  cinemas = [],
  rooms = [],
  layouts = [],
  seatTypes = DEFAULT_SEAT_TYPES,
  saveConstraint,
}: {
  cinemas?: readonly Cinema[];
  rooms?: readonly Room[];
  layouts?: readonly StoredLayout[];
  seatTypes?: readonly Pick<SeatType, 'code' | 'width' | 'maxOccupancy'>[];
  saveConstraint?: string;
} = {}) {
  const cinemaRows = new Map<string, Cinema>(cinemas.map((c) => [c.id, { ...c }]));
  const roomRows = new Map<string, Room>(rooms.map((r) => [r.id, { ...r }]));
  const layoutRows = new Map<string, StoredLayout>(
    layouts.map((l) => [
      l.header.id,
      {
        header: { ...l.header },
        seats: l.seats.map((s) => ({ ...s })),
      },
    ]),
  );
  const seatTypeMap = new Map(seatTypes.map((t) => [t.code, t]));

  const toSummary = ({ header, seats }: StoredLayout): LayoutSummary => {
    const active = seats.filter((s) => s.status === 'active');
    return {
      ...header,
      seatCount: active.length,
      capacity: active.reduce((sum, s) => sum + s.maxOccupancy, 0),
    };
  };

  const toDetail = (entry: StoredLayout): Layout => ({
    ...toSummary(entry),
    seats: [...entry.seats].sort((a, b) => a.y - b.y || a.x - b.x).map((s) => ({ ...s })),
  });

  const cinemasRepo: Pick<CinemasRepository, 'findById' | 'lockById'> = {
    async findById(id) {
      const found = cinemaRows.get(id);
      return found && { ...found };
    },
    async lockById(_trx, id) {
      const found = cinemaRows.get(id);
      return found && { ...found };
    },
  };

  const roomsRepo: Pick<RoomsRepository, 'findById' | 'lockById'> = {
    async findById(id) {
      const found = roomRows.get(id);
      return found && { ...found, experiences: [...found.experiences] };
    },
    async lockById(_trx, id) {
      const found = roomRows.get(id);
      return found && { ...found, experiences: [...found.experiences] };
    },
  };

  const seatTypesRepo: Pick<SeatTypesRepository, 'lockWidths'> = {
    async lockWidths(_trx, codes) {
      const result = new Map<string, number>();
      for (const code of new Set(codes)) {
        const found = seatTypeMap.get(code);
        if (found) result.set(code, found.width);
      }
      return result;
    },
  };

  const layoutsRepo = {
    with() {
      return layoutsRepo;
    },
    async find(roomId: string, version: LayoutStatus | number) {
      const matches = [...layoutRows.values()]
        .map((l) => l.header)
        .filter(
          (h) =>
            h.roomId === roomId &&
            (typeof version === 'number' ? h.version === version : h.status === version),
        )
        .sort((a, b) => b.version - a.version);
      return matches[0] ? { ...matches[0] } : undefined;
    },
    async findHeaderById(id: string) {
      const entry = layoutRows.get(id);
      return entry ? { ...entry.header } : undefined;
    },
    async findById(roomId: string, id: string) {
      const entry = layoutRows.get(id);
      if (!entry || entry.header.roomId !== roomId) return undefined;
      return toDetail(entry);
    },
    async detail(header: RoomLayout) {
      const entry = layoutRows.get(header.id);
      if (!entry) throw new Error('Missing layout in fake store');
      return toDetail(entry);
    },
    async countSeats(layoutId: string) {
      return layoutRows.get(layoutId)?.seats.length ?? 0;
    },
    async listPage(params: ListLayoutsParams) {
      const all = [...layoutRows.values()]
        .filter((l) => l.header.roomId === params.roomId)
        .sort(
          (a, b) => b.header.version - a.header.version || a.header.id.localeCompare(b.header.id),
        )
        .map(toSummary);
      const offset = (params.page - 1) * params.limit;
      return {
        items: all.slice(offset, offset + params.limit),
        page: params.page,
        limit: params.limit,
        total: all.length,
      };
    },
    async save(roomId: string, input: DraftInput, seats: LabelledSeat[], draft?: RoomLayout) {
      if (saveConstraint) throw pgError('23505', saveConstraint);
      const now = new Date('2026-12-16T05:00:00.000Z');
      const nextSeats: LayoutSeat[] = seats.map((s) => {
        const st = seatTypeMap.get(s.seatTypeCode)!;
        return {
          id: randomUUID(),
          x: s.x,
          y: s.y,
          seatTypeCode: s.seatTypeCode,
          rowLabel: s.rowLabel,
          columnNumber: s.columnNumber,
          status: 'active',
          width: st.width,
          maxOccupancy: st.maxOccupancy,
        };
      });

      if (draft) {
        const header: RoomLayout = {
          ...draft,
          gridRows: input.gridRows,
          gridCols: input.gridCols,
          updatedAt: now,
        };
        const updated: StoredLayout = { header, seats: nextSeats };
        layoutRows.set(header.id, updated);
        return toDetail(updated);
      }

      for (const existing of layoutRows.values()) {
        if (existing.header.roomId === roomId && existing.header.status === 'draft') {
          throw pgError('23505', 'room_layouts_draft_idx');
        }
      }
      const maxVersion = [...layoutRows.values()]
        .filter((l) => l.header.roomId === roomId)
        .reduce((max, l) => Math.max(max, l.header.version), 0);

      const header: RoomLayout = {
        id: randomUUID(),
        roomId,
        version: maxVersion + 1,
        gridRows: input.gridRows,
        gridCols: input.gridCols,
        status: 'draft',
        publishedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      const created: StoredLayout = { header, seats: nextSeats };
      layoutRows.set(header.id, created);
      return toDetail(created);
    },
    async deleteDraft(draft: RoomLayout) {
      if (draft.status !== 'draft') throw new Error('Only draft layouts can be deleted');
      const entry = layoutRows.get(draft.id);
      if (!entry || entry.header.status !== 'draft') {
        throw new Error('Draft changed while holding room lock');
      }
      const deletedSeats = entry.seats.length;
      layoutRows.delete(draft.id);
      return deletedSeats;
    },
  };

  const recordedAudits: NewAuditLog[] = [];
  const audit = {
    record: vi.fn(async (_trx: Knex.Transaction, log: NewAuditLog) => {
      recordedAudits.push(log);
    }),
  };

  const service = new LayoutService(
    fakeDb,
    roomsRepo as unknown as RoomsRepository,
    cinemasRepo as unknown as CinemasRepository,
    seatTypesRepo as unknown as SeatTypesRepository,
    audit,
    layoutsRepo as unknown as LayoutRepository,
  );

  return { layoutRows, audit, recordedAudits, service };
}

describe('LayoutService (#122)', () => {
  it('copies a retired layout into a new draft version without modifying the retired source or published layout', async () => {
    const cinema = makeCinema();
    const room = makeRoom(cinema.id);
    const retired = makeStoredLayout(
      room.id,
      1,
      'retired',
      [
        {
          x: 0,
          y: 0,
          seatTypeCode: 'STANDARD',
          rowLabel: 'A',
          columnNumber: 1,
          status: 'inactive',
        },
        { x: 2, y: 0, seatTypeCode: 'COUPLE', rowLabel: 'A', columnNumber: 2, status: 'active' },
      ],
      { gridRows: 4, gridCols: 6 },
    );
    const published = makeStoredLayout(
      room.id,
      2,
      'published',
      [{ x: 0, y: 0, seatTypeCode: 'VIP', rowLabel: 'A', columnNumber: 1 }],
      { gridRows: 6, gridCols: 10 },
    );

    const retiredSnapshot = structuredClone(retired);
    const publishedSnapshot = structuredClone(published);
    const { service, layoutRows, recordedAudits } = setup({
      cinemas: [cinema],
      rooms: [room],
      layouts: [retired, published],
    });

    const copied = await service.copyDraft(room.id, retired.header.id, actor);

    expect(copied.id).not.toBe(retired.header.id);
    expect(copied).toMatchObject({
      roomId: room.id,
      version: 3,
      status: 'draft',
      publishedAt: null,
      gridRows: 4,
      gridCols: 6,
      seatCount: 2,
      capacity: 3,
    });
    expect(copied.seats).toEqual([
      expect.objectContaining({
        x: 0,
        y: 0,
        seatTypeCode: 'STANDARD',
        rowLabel: 'A',
        columnNumber: 1,
        status: 'active',
        width: 1,
        maxOccupancy: 1,
      }),
      expect.objectContaining({
        x: 2,
        y: 0,
        seatTypeCode: 'COUPLE',
        rowLabel: 'A',
        columnNumber: 2,
        status: 'active',
        width: 2,
        maxOccupancy: 2,
      }),
    ]);

    // Source retired layout and current published layout must remain untouched
    expect(layoutRows.get(retired.header.id)).toEqual(retiredSnapshot);
    expect(layoutRows.get(published.header.id)).toEqual(publishedSnapshot);

    expect(recordedAudits).toEqual([
      expect.objectContaining({
        actorId: actor.actorId,
        cinemaId: cinema.id,
        action: 'room_layout.create',
        targetType: 'room_layout',
        targetId: copied.id,
        changes: {
          seatCount: [null, 2],
          gridRows: [null, 4],
          gridCols: [null, 6],
        },
      }),
    ]);
  });

  it('rejects copy when a draft already exists (409 LAYOUT.DRAFT_EXISTS) or when unique draft index races', async () => {
    const cinema = makeCinema();
    const room = makeRoom(cinema.id);
    const published = makeStoredLayout(room.id, 1, 'published', [
      { x: 0, y: 0, seatTypeCode: 'STANDARD', rowLabel: 'A', columnNumber: 1 },
    ]);
    const draft = makeStoredLayout(room.id, 2, 'draft', []);

    const { service, audit } = setup({
      cinemas: [cinema],
      rooms: [room],
      layouts: [published, draft],
    });

    await expect(service.copyDraft(room.id, published.header.id, actor)).rejects.toMatchObject({
      code: 'LAYOUT.DRAFT_EXISTS',
    });
    expect(audit.record).not.toHaveBeenCalled();

    // Concurrent race hitting Postgres room_layouts_draft_idx maps to LAYOUT.DRAFT_EXISTS
    const raced = setup({
      cinemas: [cinema],
      rooms: [room],
      layouts: [published],
      saveConstraint: 'room_layouts_draft_idx',
    });
    await expect(
      raced.service.copyDraft(room.id, published.header.id, actor),
    ).rejects.toMatchObject({
      code: 'LAYOUT.DRAFT_EXISTS',
    });
  });

  it('blocks copying a layout from another room or missing source/room, and blocks closed rooms/cinemas', async () => {
    const cinema = makeCinema();
    const closedCinema = makeCinema({ status: 'closed' });
    const roomA = makeRoom(cinema.id, { code: 'P01' });
    const roomB = makeRoom(cinema.id, { code: 'P02' });
    const closedRoom = makeRoom(cinema.id, { code: 'P03', status: 'closed' });
    const roomInClosedCinema = makeRoom(closedCinema.id, { code: 'P01' });

    const sourceInRoomB = makeStoredLayout(roomB.id, 1, 'published', [
      { x: 0, y: 0, seatTypeCode: 'STANDARD', rowLabel: 'A', columnNumber: 1 },
    ]);

    const { service, audit } = setup({
      cinemas: [cinema, closedCinema],
      rooms: [roomA, roomB, closedRoom, roomInClosedCinema],
      layouts: [sourceInRoomB],
    });

    // Source layout belongs to roomB, not roomA -> blocked with 404 LAYOUT.NOT_FOUND
    await expect(service.copyDraft(roomA.id, sourceInRoomB.header.id, actor)).rejects.toMatchObject(
      {
        code: 'LAYOUT.NOT_FOUND',
        details: [expect.objectContaining({ field: 'sourceLayoutId' })],
      },
    );

    // Missing source layout -> 404 LAYOUT.NOT_FOUND
    await expect(service.copyDraft(roomA.id, randomUUID(), actor)).rejects.toMatchObject({
      code: 'LAYOUT.NOT_FOUND',
    });

    // Missing target room -> 404 LAYOUT.ROOM_NOT_FOUND
    await expect(
      service.copyDraft(randomUUID(), sourceInRoomB.header.id, actor),
    ).rejects.toMatchObject({ code: 'LAYOUT.ROOM_NOT_FOUND' });

    // Closed room or closed cinema -> 409 LAYOUT.CLOSED
    await expect(
      service.copyDraft(closedRoom.id, sourceInRoomB.header.id, actor),
    ).rejects.toMatchObject({ code: 'LAYOUT.CLOSED' });
    await expect(
      service.copyDraft(roomInClosedCinema.id, sourceInRoomB.header.id, actor),
    ).rejects.toMatchObject({ code: 'LAYOUT.CLOSED' });

    expect(audit.record).not.toHaveBeenCalled();
  });

  it('deletes only the draft layout and its seats while preserving published/retired layouts used by screenings', async () => {
    const cinema = makeCinema();
    const room = makeRoom(cinema.id);
    const retiredInUse = makeStoredLayout(room.id, 1, 'retired', [
      { x: 0, y: 0, seatTypeCode: 'STANDARD', rowLabel: 'A', columnNumber: 1 },
    ]);
    const publishedInUse = makeStoredLayout(room.id, 2, 'published', [
      { x: 0, y: 0, seatTypeCode: 'VIP', rowLabel: 'A', columnNumber: 1 },
      { x: 1, y: 0, seatTypeCode: 'VIP', rowLabel: 'A', columnNumber: 2 },
    ]);
    const draft = makeStoredLayout(
      room.id,
      3,
      'draft',
      [
        { x: 0, y: 0, seatTypeCode: 'STANDARD', rowLabel: 'A', columnNumber: 1 },
        { x: 2, y: 0, seatTypeCode: 'COUPLE', rowLabel: 'A', columnNumber: 2 },
      ],
      { gridRows: 5, gridCols: 7 },
    );

    const retiredSnapshot = structuredClone(retiredInUse);
    const publishedSnapshot = structuredClone(publishedInUse);

    const { service, layoutRows, recordedAudits } = setup({
      cinemas: [cinema],
      rooms: [room],
      layouts: [retiredInUse, publishedInUse, draft],
    });

    const revision = {
      expectedDraftId: draft.header.id,
      expectedUpdatedAt: draft.header.updatedAt.toISOString(),
    };
    await service.deleteDraft(room.id, revision, actor);

    expect(layoutRows.has(draft.header.id)).toBe(false);
    expect(layoutRows.get(retiredInUse.header.id)).toEqual(retiredSnapshot);
    expect(layoutRows.get(publishedInUse.header.id)).toEqual(publishedSnapshot);
    expect(recordedAudits).toEqual([
      expect.objectContaining({
        actorId: actor.actorId,
        cinemaId: cinema.id,
        action: 'room_layout.delete',
        targetType: 'room_layout',
        targetId: draft.header.id,
        changes: {
          version: [3, null],
          seatCount: [2, null],
          gridRows: [5, null],
          gridCols: [7, null],
        },
      }),
    ]);

    // Repeating delete when only published/retired remain fails with 404 LAYOUT.DRAFT_NOT_FOUND
    // and still does not touch published/retired layouts
    await expect(service.deleteDraft(room.id, revision, actor)).rejects.toMatchObject({
      code: 'LAYOUT.DRAFT_NOT_FOUND',
    });
    expect(layoutRows.get(retiredInUse.header.id)).toEqual(retiredSnapshot);
    expect(layoutRows.get(publishedInUse.header.id)).toEqual(publishedSnapshot);
  });

  it('lists versions and reads viewer detail with accurate active seatCount/capacity and enforces cinema scope', async () => {
    const cinemaA = makeCinema();
    const cinemaB = makeCinema();
    const roomA = makeRoom(cinemaA.id);
    const roomB = makeRoom(cinemaB.id);

    const v1Retired = makeStoredLayout(roomA.id, 1, 'retired', [
      { x: 0, y: 0, seatTypeCode: 'STANDARD', rowLabel: 'A', columnNumber: 1 },
    ]);
    const v2Published = makeStoredLayout(roomA.id, 2, 'published', [
      { x: 0, y: 0, seatTypeCode: 'STANDARD', rowLabel: 'A', columnNumber: 1, status: 'inactive' },
      { x: 1, y: 0, seatTypeCode: 'VIP', rowLabel: 'A', columnNumber: 2, status: 'active' },
      { x: 2, y: 0, seatTypeCode: 'COUPLE', rowLabel: 'A', columnNumber: 3, status: 'active' },
    ]);
    const v3Draft = makeStoredLayout(roomA.id, 3, 'draft', []);
    const otherCinemaLayout = makeStoredLayout(roomB.id, 1, 'published', [
      { x: 0, y: 0, seatTypeCode: 'STANDARD', rowLabel: 'A', columnNumber: 1 },
    ]);

    const { service } = setup({
      cinemas: [cinemaA, cinemaB],
      rooms: [roomA, roomB],
      layouts: [v1Retired, v2Published, v3Draft, otherCinemaLayout],
    });

    const staffA = makeAuth('staff', cinemaA.id);
    const managerA = makeAuth('manager', cinemaA.id);
    const admin = makeAuth('admin');

    // Scoped staff lists versions in descending version order with status, publishedAt, dimensions, active seatCount & capacity
    const page = await service.listVersions(roomA.id, { page: 1, limit: 2 }, staffA);
    expect(page.total).toBe(3);
    expect(
      page.items.map((i) => ({
        version: i.version,
        status: i.status,
        seatCount: i.seatCount,
        capacity: i.capacity,
      })),
    ).toEqual([
      { version: 3, status: 'draft', seatCount: 0, capacity: 0 },
      { version: 2, status: 'published', seatCount: 2, capacity: 3 },
    ]);
    expect(page.items[0]!.publishedAt).toBeNull();
    expect(page.items[1]!.publishedAt).toBeInstanceOf(Date);

    // Detail includes all seats (active + inactive) with viewer dimensions/codes while counting only active seats in summary
    const detail = await service.getVersion(v2Published.header.id, managerA);
    expect(detail.seatCount).toBe(2);
    expect(detail.capacity).toBe(3);
    expect(detail.seats).toHaveLength(3);

    // Admin can read across cinemas
    await expect(service.getVersion(otherCinemaLayout.header.id, admin)).resolves.toMatchObject({
      id: otherCinemaLayout.header.id,
      roomId: roomB.id,
    });

    // Out-of-scope cinema returns 404 (does not leak existence)
    await expect(
      service.listVersions(roomB.id, { page: 1, limit: 20 }, staffA),
    ).rejects.toMatchObject({ code: 'LAYOUT.ROOM_NOT_FOUND' });
    await expect(service.getVersion(otherCinemaLayout.header.id, staffA)).rejects.toMatchObject({
      code: 'LAYOUT.NOT_FOUND',
    });

    // Missing room / layout returns 404
    await expect(
      service.listVersions(randomUUID(), { page: 1, limit: 20 }, admin),
    ).rejects.toMatchObject({ code: 'LAYOUT.ROOM_NOT_FOUND' });
    await expect(service.getVersion(randomUUID(), admin)).rejects.toMatchObject({
      code: 'LAYOUT.NOT_FOUND',
    });

    // Customer lacks cinema role (403); staff without assigned cinemaId fails with 401
    await expect(
      service.listVersions(roomA.id, { page: 1, limit: 20 }, makeAuth('customer')),
    ).rejects.toThrow(ForbiddenException);
    await expect(service.getVersion(v2Published.header.id, makeAuth('staff'))).rejects.toThrow(
      UnauthorizedException,
    );
  });
});

describe('Layout DTOs & route access (#122)', () => {
  it('validates and lowercases copyBody and applies pagination defaults on listLayoutsQuery', () => {
    const upperUuid = '00000000-0000-4000-8000-ABCDEFABCDEF';
    expect(copyBody.parse({ sourceLayoutId: upperUuid })).toEqual({
      sourceLayoutId: upperUuid.toLowerCase(),
    });
    expect(listLayoutsQuery.parse({})).toEqual({ page: 1, limit: 20 });
  });

  it('whitelists summary and viewer seat fields including formatted seatCode', () => {
    const stored = makeStoredLayout('00000000-0000-4000-8000-000000000010', 2, 'published', [
      { x: 0, y: 0, seatTypeCode: 'COUPLE', rowLabel: 'B', columnNumber: 7 },
    ]);
    const summaryDto = toLayoutSummaryDto({
      ...stored.header,
      seatCount: 1,
      capacity: 2,
    });
    expect(summaryDto.publishedAt).toBe(stored.header.publishedAt!.toISOString());

    const layoutDto = toLayoutDto({
      ...stored.header,
      seatCount: 1,
      capacity: 2,
      seats: stored.seats,
    });
    expect(layoutDto.seats[0]).toMatchObject({
      seatCode: 'B07',
      width: 2,
      maxOccupancy: 2,
      status: 'active',
    });
  });

  it('declares layouts:read for operational reads and layouts:manage for draft mutations', () => {
    const dummyController = {} as LayoutController;
    const roomGroup = layoutRoutes(dummyController);
    const versionGroup = roomLayoutRoutes(dummyController);

    const byKey = new Map(
      [...roomGroup.routes, ...versionGroup.routes].map((r) => [
        `${r.method.toUpperCase()} ${r.operationId}`,
        r,
      ]),
    );

    expect(byKey.get('GET listRoomLayouts')?.access).toEqual({
      mode: 'authenticated',
      permission: 'layouts:read',
    });
    expect(byKey.get('GET getRoomLayout')?.access).toEqual({
      mode: 'authenticated',
      permission: 'layouts:read',
    });
    expect(byKey.get('DELETE deleteLayoutDraft')?.access).toEqual({
      mode: 'authenticated',
      permission: 'layouts:manage',
    });
    expect(byKey.get('DELETE deleteLayoutDraft')?.status).toBe(204);
    expect(byKey.get('POST copyLayoutDraft')?.access).toEqual({
      mode: 'authenticated',
      permission: 'layouts:manage',
    });
    expect(byKey.get('POST copyLayoutDraft')?.status).toBe(201);
  });
});
