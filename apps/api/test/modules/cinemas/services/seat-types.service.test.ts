import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { describe, expect, it, vi } from 'vitest';
import type { AuditContext, NewAuditLog } from '@/modules/audit-logs';
import type { NewSeatType, SeatType } from '@/modules/cinemas/model/seat-types.model';
import type { SeatTypesRepository } from '@/modules/cinemas/model/seat-types.repository';
import { SEAT_TYPE_ERROR_CODE } from '@/modules/cinemas/seat-types.errors';
import { SeatTypesService } from '@/modules/cinemas/services/seat-types.service';

const fakeTrx = { __fakeTrx: true } as unknown as Knex.Transaction;
const fakeDb = {
  transaction: <T>(work: (trx: Knex.Transaction) => Promise<T>) => work(fakeTrx),
} as unknown as Db;

const actor: AuditContext = {
  actorId: '00000000-0000-4000-8000-000000000001',
  ipAddress: '203.0.113.10',
  requestId: 'req-seat-type-test',
};

function makeSeatType(overrides: Partial<SeatType> = {}): SeatType {
  const now = new Date('2026-12-16T00:00:00.000Z');
  return {
    code: overrides.code ?? 'STANDARD',
    name: overrides.name ?? 'Ghế thường',
    width: overrides.width ?? 1,
    maxOccupancy: overrides.maxOccupancy ?? 1,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

function pgError(code: string, constraint: string): Error & { code: string; constraint: string } {
  return Object.assign(new Error(`${code}: ${constraint}`), { code, constraint });
}

function setup({
  initial = [],
  inUseBySeats = new Set<string>(),
  deleteConstraint,
}: {
  initial?: readonly SeatType[];
  inUseBySeats?: ReadonlySet<string>;
  deleteConstraint?: string;
} = {}) {
  const rows = new Map<string, SeatType>(initial.map((item) => [item.code, { ...item }]));

  const repo: Pick<
    SeatTypesRepository,
    'lockByCode' | 'hasSeats' | 'list' | 'create' | 'update' | 'delete'
  > = {
    async lockByCode(_trx, code) {
      const found = rows.get(code);
      return found && { ...found };
    },
    async hasSeats(_trx, code) {
      return inUseBySeats.has(code);
    },
    async list(query) {
      const items = [...rows.values()];
      return { items, page: query.page, limit: query.limit, total: items.length };
    },
    async create(_trx, input: NewSeatType) {
      if (rows.has(input.code)) {
        throw pgError('23505', 'seat_types_pkey');
      }
      const created = makeSeatType(input);
      rows.set(created.code, created);
      return { ...created };
    },
    async update(_trx, code, changes) {
      const current = rows.get(code)!;
      const updated: SeatType = {
        ...current,
        ...(changes.name !== undefined ? { name: changes.name } : {}),
        ...(changes.width !== undefined ? { width: changes.width } : {}),
        ...(changes.maxOccupancy !== undefined ? { maxOccupancy: changes.maxOccupancy } : {}),
        updatedAt: new Date('2026-12-16T01:00:00.000Z'),
      };
      rows.set(code, updated);
      return { ...updated };
    },
    async delete(_trx, code) {
      if (deleteConstraint) {
        throw pgError('23503', deleteConstraint);
      }
      rows.delete(code);
    },
  };

  const recordedAudits: NewAuditLog[] = [];
  const audit = {
    record: vi.fn(async (_trx: Knex.Transaction, log: NewAuditLog) => {
      recordedAudits.push(log);
    }),
  };

  const service = new SeatTypesService(fakeDb, repo as unknown as SeatTypesRepository, audit);
  return { rows, audit, recordedAudits, service };
}

describe('SeatTypesService', () => {
  it('creates a seat type with independent width/maxOccupancy and records audit with targetKey', async () => {
    const { service, recordedAudits } = setup();

    const created = await service.create(
      { code: 'SOFA', name: 'Sofa đôi', width: 3, maxOccupancy: 2 },
      actor,
    );

    expect(created).toMatchObject({ code: 'SOFA', name: 'Sofa đôi', width: 3, maxOccupancy: 2 });
    expect(recordedAudits).toEqual([
      expect.objectContaining({
        actorId: actor.actorId,
        action: 'seat_type.create',
        targetType: 'seat_type',
        targetKey: 'SOFA',
      }),
    ]);
  });

  it('maps duplicate code on create to 409 SEAT_TYPE.CODE_TAKEN', async () => {
    const { service, audit } = setup({ initial: [makeSeatType({ code: 'VIP' })] });

    await expect(
      service.create({ code: 'VIP', name: 'Another VIP', width: 1, maxOccupancy: 1 }, actor),
    ).rejects.toMatchObject({
      code: SEAT_TYPE_ERROR_CODE.CODE_TAKEN,
      details: [expect.objectContaining({ field: 'code' })],
    });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('blocks changing width or maxOccupancy when seats use the type (409 SEAT_TYPE.IN_USE)', async () => {
    const { service, audit } = setup({
      initial: [makeSeatType({ code: 'COUPLE', name: 'Ghế đôi', width: 2, maxOccupancy: 2 })],
      inUseBySeats: new Set(['COUPLE']),
    });

    await expect(service.update('COUPLE', { width: 3 }, actor)).rejects.toMatchObject({
      code: SEAT_TYPE_ERROR_CODE.IN_USE,
      details: [expect.objectContaining({ field: 'width' })],
    });
    await expect(service.update('COUPLE', { maxOccupancy: 3 }, actor)).rejects.toMatchObject({
      code: SEAT_TYPE_ERROR_CODE.IN_USE,
      details: [expect.objectContaining({ field: 'maxOccupancy' })],
    });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('allows renaming an in-use seat type (even when echoing unchanged shape) and updates unused shape', async () => {
    const { service, recordedAudits } = setup({
      initial: [
        makeSeatType({ code: 'COUPLE', name: 'Ghế đôi', width: 2, maxOccupancy: 2 }),
        makeSeatType({ code: 'RECLINER', name: 'Ghế nằm', width: 2, maxOccupancy: 1 }),
      ],
      inUseBySeats: new Set(['COUPLE']),
    });

    const renamed = await service.update(
      'COUPLE',
      { name: 'Ghế đôi Sweetbox', width: 2, maxOccupancy: 2 },
      actor,
    );
    expect(renamed).toMatchObject({ name: 'Ghế đôi Sweetbox', width: 2, maxOccupancy: 2 });

    const reshaped = await service.update('RECLINER', { width: 3, maxOccupancy: 2 }, actor);
    expect(reshaped).toMatchObject({ width: 3, maxOccupancy: 2 });

    expect(recordedAudits).toEqual([
      expect.objectContaining({
        action: 'seat_type.update',
        targetType: 'seat_type',
        targetKey: 'COUPLE',
        changes: { name: ['Ghế đôi', 'Ghế đôi Sweetbox'] },
      }),
      expect.objectContaining({
        action: 'seat_type.update',
        targetType: 'seat_type',
        targetKey: 'RECLINER',
        changes: { width: [2, 3], maxOccupancy: [1, 2] },
      }),
    ]);
  });

  it('returns 404 SEAT_TYPE.NOT_FOUND when updating or deleting a missing code', async () => {
    const { service } = setup();

    await expect(service.update('MISSING', { name: 'X' }, actor)).rejects.toMatchObject({
      code: SEAT_TYPE_ERROR_CODE.NOT_FOUND,
    });
    await expect(service.delete('MISSING', actor)).rejects.toMatchObject({
      code: SEAT_TYPE_ERROR_CODE.NOT_FOUND,
    });
  });

  it('preserves unrelated foreign key errors raised by audit logging', async () => {
    const row = makeSeatType({ code: 'VIP' });
    const { service, audit } = setup({ initial: [row] });
    const error = pgError('23503', 'audit_logs_actor_id_fkey');
    audit.record.mockRejectedValueOnce(error);

    await expect(service.delete(row.code, actor)).rejects.toBe(error);
  });

  it.each(['seats_seat_type_code_fkey', 'seat_prices_seat_type_code_fkey'])(
    'blocks deleting a seat type referenced by %s with 409 SEAT_TYPE.IN_USE',
    async (constraint) => {
      const { service, audit } = setup({
        initial: [makeSeatType({ code: 'VIP' })],
        deleteConstraint: constraint,
      });

      await expect(service.delete('VIP', actor)).rejects.toMatchObject({
        code: SEAT_TYPE_ERROR_CODE.IN_USE,
      });
      expect(audit.record).not.toHaveBeenCalled();
    },
  );

  it('deletes an unused seat type and records seat_type.delete audit with targetKey', async () => {
    const { service, rows, recordedAudits } = setup({
      initial: [makeSeatType({ code: 'TEMP', name: 'Temporary' })],
    });

    await service.delete('TEMP', actor);

    expect(rows.has('TEMP')).toBe(false);
    expect(recordedAudits).toEqual([
      expect.objectContaining({
        action: 'seat_type.delete',
        targetType: 'seat_type',
        targetKey: 'TEMP',
      }),
    ]);
  });
});
