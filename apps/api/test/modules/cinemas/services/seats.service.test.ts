import { randomUUID } from 'node:crypto';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/common/auth';
import type { AuditContext, NewAuditLog } from '@/modules/audit-logs';
import type { SeatsController } from '@/modules/cinemas/http/seats.controller';
import {
  toScreeningSeatInventoryDto,
  toSeatDto,
  updateSeatStatusBodySchema,
} from '@/modules/cinemas/http/seats.dto';
import { catalogSeatRoutes, seatRoutes } from '@/modules/cinemas/http/seats.routes';
import type { Layout, LayoutSeat, Seat, SeatWithScope } from '@/modules/cinemas/model/layout.model';
import type { LayoutRepository } from '@/modules/cinemas/model/layout.repository';
import type { SeatsRepository } from '@/modules/cinemas/model/seats.repository';
import { SeatException } from '@/modules/cinemas/seats.errors';
import type {
  OnSaleScreeningDate,
  OrderSeatClaims,
  PublicScreeningReader,
  SeatClaimStatus,
  SeatPricingCoverage,
  SeatShowtimeUsage,
} from '@/modules/cinemas/services/seat-ports';
import { resolveSeatAvailability } from '@/modules/cinemas/services/seats.policy';
import { SeatsService } from '@/modules/cinemas/services/seats.service';

const fakeTrx = { __fakeTrx: true } as unknown as Knex.Transaction;
const fakeDb = {
  transaction: <T>(work: (trx: Knex.Transaction) => Promise<T>) => work(fakeTrx),
} as unknown as Db;

const actor: AuditContext = {
  actorId: '00000000-0000-4000-8000-000000000001',
  ipAddress: '203.0.113.10',
  requestId: 'req-seat-test',
};

function makeAuth(role: AuthContext['role'], cinemaId?: string): AuthContext {
  return {
    userId: actor.actorId,
    sessionId: randomUUID(),
    role,
    cinemaId,
  };
}

function makeLayoutSeat(overrides: Partial<LayoutSeat> = {}): LayoutSeat {
  return {
    id: overrides.id ?? randomUUID(),
    x: overrides.x ?? 0,
    y: overrides.y ?? 0,
    seatTypeCode: overrides.seatTypeCode ?? 'STANDARD',
    rowLabel: overrides.rowLabel ?? 'A',
    columnNumber: overrides.columnNumber ?? 1,
    status: overrides.status ?? 'active',
    width: overrides.width ?? 1,
    maxOccupancy: overrides.maxOccupancy ?? 1,
  };
}

function makeLayout(seats: LayoutSeat[], overrides: Partial<Layout> = {}): Layout {
  const now = new Date('2026-12-18T00:00:00.000Z');
  const active = seats.filter((s) => s.status === 'active');
  return {
    id: overrides.id ?? randomUUID(),
    roomId: overrides.roomId ?? randomUUID(),
    version: overrides.version ?? 1,
    gridRows: overrides.gridRows ?? 5,
    gridCols: overrides.gridCols ?? 8,
    status: overrides.status ?? 'retired',
    publishedAt: overrides.publishedAt ?? now,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
    seats,
    seatCount: active.length,
    capacity: active.reduce((sum, s) => sum + s.maxOccupancy, 0),
  };
}

function makeScopedSeat(overrides: Partial<SeatWithScope> = {}): SeatWithScope {
  const now = new Date('2026-12-18T00:00:00.000Z');
  return {
    id: overrides.id ?? randomUUID(),
    layoutId: overrides.layoutId ?? randomUUID(),
    roomId: overrides.roomId ?? randomUUID(),
    cinemaId: overrides.cinemaId ?? randomUUID(),
    seatTypeCode: overrides.seatTypeCode ?? 'STANDARD',
    x: overrides.x ?? 0,
    y: overrides.y ?? 0,
    rowLabel: overrides.rowLabel ?? 'A',
    columnNumber: overrides.columnNumber ?? 1,
    width: overrides.width ?? 1,
    maxOccupancy: overrides.maxOccupancy ?? 1,
    status: overrides.status ?? 'active',
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
    cinemaStatus: overrides.cinemaStatus ?? 'active',
    roomStatus: overrides.roomStatus ?? 'active',
    layoutStatus: overrides.layoutStatus ?? 'published',
  };
}

function createHarness(options: {
  layout?: Layout;
  screening?: { id: string; layoutId: string };
  claimsBySeat?: Map<string, SeatClaimStatus>;
  scopedSeat?: SeatWithScope;
  activeShowtimeIds?: string[];
  claimedSeatIds?: Set<string>;
  onSaleDates?: OnSaleScreeningDate[];
  seatTypePriced?: boolean;
  clock?: () => Date;
  onLockShowtimes?: () => void;
}) {
  const callOrder: string[] = [];
  const auditRecords: NewAuditLog[] = [];
  const byShowtimeSeats = vi.fn(async () => options.claimsBySeat ?? new Map());
  const claimedSeatIdsInShowtimes = vi.fn(async () => {
    callOrder.push('claims.check');
    return options.claimedSeatIds ?? new Set<string>();
  });

  const seatsRepo = {
    findWithScope: vi.fn(async () => options.scopedSeat),
    lockParents: vi.fn(async () => {
      callOrder.push('seats.lockParents');
      if (!options.scopedSeat) return undefined;
      return {
        cinemaStatus: options.scopedSeat.cinemaStatus,
        roomStatus: options.scopedSeat.roomStatus,
        layoutStatus: options.scopedSeat.layoutStatus,
      };
    }),
    lockById: vi.fn(async () => {
      callOrder.push('seats.lockById');
      if (!options.scopedSeat) return undefined;
      const {
        id,
        layoutId,
        seatTypeCode,
        x,
        y,
        rowLabel,
        columnNumber,
        status,
        createdAt,
        updatedAt,
      } = options.scopedSeat;
      return {
        id,
        layoutId,
        seatTypeCode,
        x,
        y,
        rowLabel,
        columnNumber,
        status,
        createdAt,
        updatedAt,
      } satisfies Seat;
    }),
    updateStatus: vi.fn<SeatsRepository['updateStatus']>(async (_trx, _id, status) => {
      callOrder.push('seats.updateStatus');
      const base = options.scopedSeat!;
      return {
        id: base.id,
        layoutId: base.layoutId,
        seatTypeCode: base.seatTypeCode,
        x: base.x,
        y: base.y,
        rowLabel: base.rowLabel,
        columnNumber: base.columnNumber,
        status,
        createdAt: base.createdAt,
        updatedAt: new Date('2026-12-18T10:00:00.000Z'),
      } satisfies Seat;
    }),
  } as unknown as SeatsRepository;

  const layoutsRepo = {
    findLayoutById: vi.fn(async () => options.layout),
  } as unknown as Pick<LayoutRepository, 'findLayoutById'>;

  const screeningsReader = {
    findPublicById: vi.fn(async () => options.screening),
  } satisfies PublicScreeningReader;

  const showtimeUsage = {
    lockActiveShowtimeIdsByLayout: vi.fn(async () => {
      callOrder.push('showtimes.lock');
      options.onLockShowtimes?.();
      return options.activeShowtimeIds ?? [];
    }),
    onSaleScreeningDatesByLayout: vi.fn(async () => {
      callOrder.push('showtimes.onSaleDates');
      return options.onSaleDates ?? [];
    }),
  } satisfies SeatShowtimeUsage;

  const claimsPort = {
    byShowtimeSeats,
    claimedSeatIdsInShowtimes,
  } satisfies OrderSeatClaims;

  const pricingPort = {
    ensureSeatTypePriced: vi.fn(async (_trx, _code, readScreenings) => {
      callOrder.push('pricing.ensurePriced');
      await readScreenings();
      return options.seatTypePriced ?? true;
    }),
  } satisfies SeatPricingCoverage;

  const audit = {
    record: vi.fn(async (_trx, log: NewAuditLog) => {
      callOrder.push('audit.record');
      auditRecords.push(log);
    }),
  };

  const service = new SeatsService(
    fakeDb,
    seatsRepo,
    layoutsRepo,
    screeningsReader,
    showtimeUsage,
    claimsPort,
    pricingPort,
    audit,
    options.clock,
  );

  return {
    service,
    callOrder,
    auditRecords,
    seatsRepo,
    layoutsRepo,
    screeningsReader,
    showtimeUsage,
    pricingPort,
    byShowtimeSeats,
    claimedSeatIdsInShowtimes,
  };
}

describe('resolveSeatAvailability', () => {
  it('maps inactive seats to unavailable regardless of claims', () => {
    expect(resolveSeatAvailability('inactive', undefined)).toBe('unavailable');
    expect(resolveSeatAvailability('inactive', 'held')).toBe('unavailable');
    expect(resolveSeatAvailability('inactive', 'sold')).toBe('unavailable');
  });

  it('maps active seats by claim status', () => {
    expect(resolveSeatAvailability('active', undefined)).toBe('available');
    expect(resolveSeatAvailability('active', 'held')).toBe('held');
    expect(resolveSeatAvailability('active', 'sold')).toBe('sold');
  });
});

describe('SeatsService.getScreeningInventory', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads the retired layout locked on the screening, preserves couple/triple dimensions and inactive seats, and avoids N+1 queries', async () => {
    vi.useFakeTimers();
    const now = new Date('2026-12-18T08:00:00.000Z');
    vi.setSystemTime(now);

    const showtimeId = randomUUID();
    const singleSeat = makeLayoutSeat({ x: 0, y: 0, rowLabel: 'A', columnNumber: 1 });
    const coupleSeat = makeLayoutSeat({
      x: 1,
      y: 0,
      seatTypeCode: 'COUPLE',
      rowLabel: 'A',
      columnNumber: 2,
      width: 2,
      maxOccupancy: 2,
    });
    const tripleSeat = makeLayoutSeat({
      x: 3,
      y: 0,
      seatTypeCode: 'TRIPLE',
      rowLabel: 'A',
      columnNumber: 3,
      width: 3,
      maxOccupancy: 3,
    });
    const brokenSeat = makeLayoutSeat({
      x: 0,
      y: 1,
      rowLabel: 'B',
      columnNumber: 1,
      status: 'inactive',
    });
    const extraSeats = Array.from({ length: 16 }, (_, idx) =>
      makeLayoutSeat({
        x: idx % 8,
        y: 2 + Math.floor(idx / 8),
        rowLabel: 'C',
        columnNumber: idx + 1,
      }),
    );
    const allSeats = [singleSeat, coupleSeat, tripleSeat, brokenSeat, ...extraSeats];
    const oldLayout = makeLayout(allSeats, { status: 'retired', version: 1 });

    const claimsBySeat = new Map<string, SeatClaimStatus>([
      [coupleSeat.id, 'held'],
      [tripleSeat.id, 'sold'],
      [brokenSeat.id, 'held'],
    ]);

    const h = createHarness({
      screening: { id: showtimeId, layoutId: oldLayout.id },
      layout: oldLayout,
      claimsBySeat,
    });

    const inventory = await h.service.getScreeningInventory(showtimeId);

    expect(inventory.showtimeId).toBe(showtimeId);
    expect(inventory.layoutId).toBe(oldLayout.id);
    expect(inventory.version).toBe(1);
    // Physical screening capacity includes inactive seats (1 + 2 + 3 + 1 + 16 = 23).
    expect(inventory.capacity).toBe(23);
    expect(inventory.seats).toHaveLength(20);

    expect(inventory.seats[0]).toMatchObject({ id: singleSeat.id, availability: 'available' });
    expect(inventory.seats[1]).toMatchObject({
      id: coupleSeat.id,
      width: 2,
      maxOccupancy: 2,
      availability: 'held',
    });
    expect(inventory.seats[2]).toMatchObject({
      id: tripleSeat.id,
      width: 3,
      maxOccupancy: 3,
      availability: 'sold',
    });
    expect(inventory.seats[3]).toMatchObject({
      id: brokenSeat.id,
      status: 'inactive',
      availability: 'unavailable',
    });

    // Single batch claim lookup regardless of seat count (no N+1).
    expect(h.byShowtimeSeats).toHaveBeenCalledTimes(1);
    expect(h.byShowtimeSeats).toHaveBeenCalledWith(
      fakeTrx,
      showtimeId,
      allSeats.map((s) => s.id),
      now,
    );

    const dto = toScreeningSeatInventoryDto(inventory);
    expect(dto.seats[1]).not.toHaveProperty('owner');
    expect(dto.seats[1]).not.toHaveProperty('contactEmail');
  });

  it('throws 404 SEAT.SHOWTIME_NOT_FOUND for hidden or missing screenings', async () => {
    const h = createHarness({ screening: undefined });
    await expect(h.service.getScreeningInventory(randomUUID())).rejects.toMatchObject({
      code: 'SEAT.SHOWTIME_NOT_FOUND',
    });
  });
});

describe('SeatsService.updateStatus', () => {
  it('returns 404 SEAT.NOT_FOUND when seat is missing or outside manager cinema scope', async () => {
    const otherCinemaSeat = makeScopedSeat({ cinemaId: randomUUID() });
    const h = createHarness({ scopedSeat: otherCinemaSeat });

    await expect(
      h.service.updateStatus(
        otherCinemaSeat.id,
        { status: 'inactive' },
        makeAuth('manager', randomUUID()),
        actor,
      ),
    ).rejects.toThrow(SeatException);

    const missing = createHarness({ scopedSeat: undefined });
    await expect(
      missing.service.updateStatus(randomUUID(), { status: 'inactive' }, makeAuth('admin'), actor),
    ).rejects.toMatchObject({ code: 'SEAT.NOT_FOUND' });
  });

  it('locks active screenings before seat row (matching #148) and blocks 409 SEAT.IN_USE when claimed', async () => {
    const seat = makeScopedSeat({ status: 'active' });
    const showtimeId = randomUUID();
    const h = createHarness({
      scopedSeat: seat,
      activeShowtimeIds: [showtimeId],
      claimedSeatIds: new Set([seat.id]),
    });

    await expect(
      h.service.updateStatus(seat.id, { status: 'inactive' }, makeAuth('admin'), actor),
    ).rejects.toMatchObject({ code: 'SEAT.IN_USE' });

    expect(h.callOrder).toEqual([
      'seats.lockParents',
      'showtimes.lock',
      'seats.lockById',
      'claims.check',
    ]);
    expect(h.auditRecords).toHaveLength(0);
  });

  it('blocks 409 SEAT.CLOSED when cinema or room is closed', async () => {
    const seat = makeScopedSeat({ cinemaStatus: 'closed' });
    const h = createHarness({ scopedSeat: seat });

    await expect(
      h.service.updateStatus(seat.id, { status: 'inactive' }, makeAuth('admin'), actor),
    ).rejects.toMatchObject({ code: 'SEAT.CLOSED' });
  });

  it('updates seat status and records audit log inside transaction when unblocked', async () => {
    const seat = makeScopedSeat({ status: 'active', width: 2, maxOccupancy: 2 });
    const h = createHarness({
      scopedSeat: seat,
      activeShowtimeIds: [randomUUID()],
      claimedSeatIds: new Set(),
    });

    const updated = await h.service.updateStatus(
      seat.id,
      { status: 'inactive' },
      makeAuth('manager', seat.cinemaId),
      actor,
    );

    expect(updated.status).toBe('inactive');
    expect(h.callOrder).toEqual([
      'seats.lockParents',
      'showtimes.lock',
      'seats.lockById',
      'claims.check',
      'seats.updateStatus',
      'audit.record',
    ]);
    expect(h.auditRecords).toEqual([
      expect.objectContaining({
        cinemaId: seat.cinemaId,
        action: 'seat.status_change',
        targetType: 'seat',
        targetId: seat.id,
        changes: { status: ['active', 'inactive'] },
      }),
    ]);

    const dto = toSeatDto(updated);
    expect(dto).toMatchObject({
      id: seat.id,
      layoutId: seat.layoutId,
      width: 2,
      maxOccupancy: 2,
      status: 'inactive',
      seatCode: 'A01',
    });
  });

  it('is idempotent when status is unchanged and skips audit', async () => {
    const seat = makeScopedSeat({ status: 'active' });
    const h = createHarness({ scopedSeat: seat });

    const result = await h.service.updateStatus(
      seat.id,
      { status: 'active' },
      makeAuth('admin'),
      actor,
    );

    expect(result.status).toBe('active');
    expect(h.auditRecords).toHaveLength(0);
    expect(h.pricingPort.ensureSeatTypePriced).not.toHaveBeenCalled();
  });

  it('rejects activating a seat with 409 SEAT.MISSING_PRICE when an on-sale screening lacks a base price, without updating or auditing', async () => {
    const seat = makeScopedSeat({
      status: 'inactive',
      seatTypeCode: 'TRIPLE',
      layoutStatus: 'retired',
      width: 3,
      maxOccupancy: 3,
    });
    const h = createHarness({
      scopedSeat: seat,
      onSaleDates: [{ cinemaId: seat.cinemaId, showDate: '2099-01-01' }],
      seatTypePriced: false,
    });

    await expect(
      h.service.updateStatus(seat.id, { status: 'active' }, makeAuth('admin'), actor),
    ).rejects.toMatchObject({ code: 'SEAT.MISSING_PRICE' });

    expect(h.callOrder).toEqual([
      'seats.lockParents',
      'seats.lockById',
      'pricing.ensurePriced',
      'showtimes.onSaleDates',
    ]);
    expect(h.seatsRepo.updateStatus).not.toHaveBeenCalled();
    expect(h.auditRecords).toHaveLength(0);
  });

  it('activates a seat and records audit when all on-sale screenings have a base price', async () => {
    const seat = makeScopedSeat({
      status: 'inactive',
      seatTypeCode: 'TRIPLE',
      layoutStatus: 'retired',
      width: 3,
      maxOccupancy: 3,
    });
    const h = createHarness({
      scopedSeat: seat,
      onSaleDates: [{ cinemaId: seat.cinemaId, showDate: '2099-01-01' }],
      seatTypePriced: true,
    });

    const updated = await h.service.updateStatus(
      seat.id,
      { status: 'active' },
      makeAuth('admin'),
      actor,
    );

    expect(updated.status).toBe('active');
    expect(h.callOrder).toEqual([
      'seats.lockParents',
      'seats.lockById',
      'pricing.ensurePriced',
      'showtimes.onSaleDates',
      'seats.updateStatus',
      'audit.record',
    ]);
    expect(h.auditRecords).toHaveLength(1);
  });

  it('re-reads the clock after acquiring locks so holds that expired during lock wait do not block deactivation', async () => {
    let now = new Date('2026-12-18T10:00:00.000Z');
    const afterLockWait = new Date('2026-12-18T10:05:00.000Z');
    const seat = makeScopedSeat({ status: 'active' });
    const showtimeId = randomUUID();
    const h = createHarness({
      scopedSeat: seat,
      activeShowtimeIds: [showtimeId],
      claimedSeatIds: new Set(),
      clock: () => now,
      onLockShowtimes: () => {
        now = afterLockWait;
      },
    });

    await h.service.updateStatus(seat.id, { status: 'inactive' }, makeAuth('admin'), actor);

    expect(h.showtimeUsage.lockActiveShowtimeIdsByLayout).toHaveBeenCalledWith(
      fakeTrx,
      seat.layoutId,
      new Date('2026-12-18T10:00:00.000Z'),
    );
    expect(h.claimedSeatIdsInShowtimes).toHaveBeenCalledWith(
      fakeTrx,
      [showtimeId],
      [seat.id],
      afterLockWait,
    );
  });
});

describe('Seats HTTP contract & routes', () => {
  it('accepts only active/inactive status and rejects structural edits', () => {
    expect(updateSeatStatusBodySchema.safeParse({ status: 'inactive' }).success).toBe(true);
    expect(updateSeatStatusBodySchema.safeParse({ status: 'active' }).success).toBe(true);
    expect(updateSeatStatusBodySchema.safeParse({ status: 'inactive', x: 1 }).success).toBe(false);
    expect(updateSeatStatusBodySchema.safeParse({ status: 'inactive', width: 2 }).success).toBe(
      false,
    );
    expect(
      updateSeatStatusBodySchema.safeParse({ status: 'inactive', rowLabel: 'B' }).success,
    ).toBe(false);
    expect(updateSeatStatusBodySchema.safeParse({ status: 'broken' }).success).toBe(false);
  });

  it('declares expected access and error statuses in routes', () => {
    const controller = {} as SeatsController;
    const publicGroup = catalogSeatRoutes(controller);
    const adminGroup = seatRoutes(controller);

    expect(publicGroup.routes[0]).toMatchObject({
      method: 'get',
      path: '/:id/seats',
      access: { mode: 'public' },
      errors: [404],
    });
    expect(adminGroup.routes[0]).toMatchObject({
      method: 'patch',
      path: '/:id/status',
      access: { mode: 'authenticated', permission: 'seats:manage' },
      errors: [404, 409],
    });
  });
});
