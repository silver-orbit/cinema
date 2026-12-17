import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditContext, NewAuditLog } from '@/modules/audit-logs';
import { COMBO_ERROR_CODE } from '@/modules/combos/combos.errors';
import type { Combo, ComboChanges, NewCombo } from '@/modules/combos/model/combos.model';
import type { CombosRepository } from '@/modules/combos/model/combos.repository';
import { CombosService } from '@/modules/combos/services/combos.service';

const fakeTrx = { __fakeTrx: true } as unknown as Knex.Transaction;
const fakeDb = {
  transaction: <T>(work: (trx: Knex.Transaction) => Promise<T>) => work(fakeTrx),
} as unknown as Db;

const actor: AuditContext = {
  actorId: '00000000-0000-4000-8000-000000000001',
  ipAddress: '203.0.113.10',
  requestId: 'req-combo-test',
};

const COMBO_ID_1 = '00000000-0000-4000-8000-000000000101';
const COMBO_ID_2 = '00000000-0000-4000-8000-000000000102';

function makeCombo(overrides: Partial<Combo> = {}): Combo {
  const now = new Date();
  return {
    id: overrides.id ?? COMBO_ID_1,
    code: overrides.code ?? 'CB-SOLO',
    name: overrides.name ?? 'Combo Solo',
    description:
      overrides.description === undefined ? '1 popcorn + 1 drink' : overrides.description,
    imageUrl:
      overrides.imageUrl === undefined
        ? 'https://cdn.example.com/combos/solo.png'
        : overrides.imageUrl,
    price: overrides.price ?? 79_000,
    status: overrides.status ?? 'active',
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

function pgError(code: string, constraint: string): Error & { code: string; constraint: string } {
  return Object.assign(new Error(`${code}: ${constraint}`), { code, constraint });
}

function setup({
  initial = [],
  referencedIds = new Set<string>(),
}: {
  initial?: readonly Combo[];
  referencedIds?: ReadonlySet<string>;
} = {}) {
  const rows = new Map<string, Combo>(initial.map((item) => [item.id, { ...item }]));
  let sequence = 1;

  const createSpy = vi.fn(async (_trx: Knex.Transaction, input: NewCombo): Promise<Combo> => {
    for (const existing of rows.values()) {
      if (existing.code === input.code) {
        throw pgError('23505', 'combos_code_key');
      }
    }
    const now = new Date();
    const created: Combo = {
      id: `00000000-0000-4000-8000-${String(200 + sequence++).padStart(12, '0')}`,
      code: input.code,
      name: input.name,
      description: input.description ?? null,
      imageUrl: input.imageUrl ?? null,
      price: input.price,
      status: input.status ?? 'active',
      createdAt: now,
      updatedAt: now,
    };
    rows.set(created.id, created);
    return { ...created };
  });

  const updateSpy = vi.fn(
    async (_trx: Knex.Transaction, id: string, changes: ComboChanges): Promise<Combo> => {
      const current = rows.get(id)!;
      if (changes.code !== undefined) {
        for (const existing of rows.values()) {
          if (existing.id !== id && existing.code === changes.code) {
            throw pgError('23505', 'combos_code_key');
          }
        }
      }
      // Spread `changes` directly so tests verify CombosService stripped unwhitelisted fields.
      const updated: Combo = {
        ...current,
        ...changes,
        updatedAt: new Date(),
      };
      rows.set(id, updated);
      return { ...updated };
    },
  );

  const repo: Pick<
    CombosRepository,
    'findById' | 'lockById' | 'list' | 'create' | 'update' | 'delete'
  > = {
    async findById(id) {
      const found = rows.get(id);
      return found && { ...found };
    },
    async lockById(_trx, id) {
      const found = rows.get(id);
      return found && { ...found };
    },
    async list(query) {
      const items = [...rows.values()];
      return { items, page: query.page, limit: query.limit, total: items.length };
    },
    create: createSpy,
    update: updateSpy,
    async delete(_trx, id) {
      if (referencedIds.has(id)) {
        throw pgError('23503', 'cinema_combos_combo_id_fkey');
      }
      rows.delete(id);
    },
  };

  const recordedAudits: NewAuditLog[] = [];
  const audit = {
    record: vi.fn(async (_trx: Knex.Transaction, log: NewAuditLog) => {
      recordedAudits.push(log);
    }),
  };

  const service = new CombosService(fakeDb, repo as unknown as CombosRepository, audit);
  return { rows, createSpy, updateSpy, audit, recordedAudits, service };
}

describe('CombosService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T00:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates a combo with normalized code, defaults status to active, strips extra fields, and records combo.create audit', async () => {
    const { service, createSpy, recordedAudits } = setup();

    const created = await service.create(
      {
        code: '  cb_couple  ',
        name: 'Combo Couple',
        price: 129_000,
        imageUrl: 'https://cdn.example.com/combos/couple.jpg',
        ...({ cinemaId: '00000000-0000-4000-8000-000000000999', priceOverride: 0 } as object),
      } as NewCombo,
      actor,
    );

    expect(createSpy).toHaveBeenCalledWith(fakeTrx, {
      code: 'CB_COUPLE',
      name: 'Combo Couple',
      price: 129_000,
      imageUrl: 'https://cdn.example.com/combos/couple.jpg',
    });
    expect(created).toMatchObject({
      code: 'CB_COUPLE',
      name: 'Combo Couple',
      description: null,
      imageUrl: 'https://cdn.example.com/combos/couple.jpg',
      price: 129_000,
      status: 'active',
    });
    expect(recordedAudits).toEqual([
      expect.objectContaining({
        actorId: actor.actorId,
        action: 'combo.create',
        targetType: 'combo',
        targetId: created.id,
        changes: {
          code: [null, 'CB_COUPLE'],
          name: [null, 'Combo Couple'],
          imageUrl: [null, 'https://cdn.example.com/combos/couple.jpg'],
          price: [null, 129_000],
          status: [null, 'active'],
        },
      }),
    ]);
  });

  it('maps duplicate code on create and update to 409 COMBO.CODE_TAKEN', async () => {
    const { service, audit } = setup({
      initial: [
        makeCombo({ id: COMBO_ID_1, code: 'CB-SOLO' }),
        makeCombo({ id: COMBO_ID_2, code: 'CB-FAMILY' }),
      ],
    });

    await expect(
      service.create({ code: ' cb-solo ', name: 'Duplicate', price: 50_000 }, actor),
    ).rejects.toMatchObject({
      code: COMBO_ERROR_CODE.CODE_TAKEN,
      details: [expect.objectContaining({ field: 'code' })],
    });

    await expect(service.update(COMBO_ID_2, { code: 'cb-solo' }, actor)).rejects.toMatchObject({
      code: COMBO_ERROR_CODE.CODE_TAKEN,
      details: [expect.objectContaining({ field: 'code' })],
    });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('returns combo on get and throws 404 COMBO.NOT_FOUND when missing on get, update, or delete', async () => {
    const existing = makeCombo({ id: COMBO_ID_1 });
    const { service } = setup({ initial: [existing] });

    await expect(service.get(COMBO_ID_1)).resolves.toMatchObject({
      id: COMBO_ID_1,
      code: 'CB-SOLO',
    });

    const missingId = '00000000-0000-4000-8000-000000000404';
    await expect(service.get(missingId)).rejects.toMatchObject({
      code: COMBO_ERROR_CODE.NOT_FOUND,
    });
    await expect(service.update(missingId, { name: 'X' }, actor)).rejects.toMatchObject({
      code: COMBO_ERROR_CODE.NOT_FOUND,
    });
    await expect(service.delete(missingId, actor)).rejects.toMatchObject({
      code: COMBO_ERROR_CODE.NOT_FOUND,
    });
  });

  it('whitelists PATCH fields (ignoring id, cinemaId, priceOverride, active) and records combo.update only for changed fields', async () => {
    const initial = makeCombo({
      id: COMBO_ID_1,
      code: 'CB-SOLO',
      name: 'Combo Solo',
      description: 'Old description',
      price: 79_000,
    });
    const { service, updateSpy, recordedAudits } = setup({ initial: [initial] });

    vi.advanceTimersByTime(60_000);
    const updated = await service.update(
      COMBO_ID_1,
      {
        name: 'Combo Solo Plus',
        description: null,
        price: 79_000,
        ...({
          id: '00000000-0000-4000-8000-000000000999',
          cinemaId: '00000000-0000-4000-8000-000000000888',
          priceOverride: 10_000,
          active: false,
        } as object),
      } as ComboChanges,
      actor,
    );

    expect(updateSpy).toHaveBeenCalledWith(fakeTrx, COMBO_ID_1, {
      name: 'Combo Solo Plus',
      description: null,
      price: 79_000,
    });
    expect(updated.id).toBe(COMBO_ID_1);
    expect(updated).not.toHaveProperty('cinemaId');
    expect(updated).not.toHaveProperty('priceOverride');
    expect(recordedAudits).toEqual([
      expect.objectContaining({
        action: 'combo.update',
        targetType: 'combo',
        targetId: COMBO_ID_1,
        changes: {
          name: ['Combo Solo', 'Combo Solo Plus'],
          description: ['Old description', null],
        },
      }),
    ]);
  });

  it('allows deactivating an in-use combo and records combo.status_change separately from combo.update', async () => {
    const initial = makeCombo({ id: COMBO_ID_1, price: 79_000, status: 'active' });
    const { service, recordedAudits } = setup({
      initial: [initial],
      referencedIds: new Set([COMBO_ID_1]),
    });

    const deactivated = await service.update(
      COMBO_ID_1,
      { price: 85_000, status: 'inactive' },
      actor,
    );
    expect(deactivated).toMatchObject({ id: COMBO_ID_1, price: 85_000, status: 'inactive' });

    // Echoing unchanged values writes no audit entries
    await service.update(COMBO_ID_1, { price: 85_000, status: 'inactive' }, actor);

    expect(recordedAudits).toEqual([
      expect.objectContaining({
        action: 'combo.update',
        targetType: 'combo',
        targetId: COMBO_ID_1,
        changes: { price: [79_000, 85_000] },
      }),
      expect.objectContaining({
        action: 'combo.status_change',
        targetType: 'combo',
        targetId: COMBO_ID_1,
        changes: { status: ['active', 'inactive'] },
      }),
    ]);
  });

  it('blocks deleting a combo referenced by cinema offerings with 409 COMBO.IN_USE', async () => {
    const { service, rows, audit } = setup({
      initial: [makeCombo({ id: COMBO_ID_1, status: 'inactive' })],
      referencedIds: new Set([COMBO_ID_1]),
    });

    await expect(service.delete(COMBO_ID_1, actor)).rejects.toMatchObject({
      code: COMBO_ERROR_CODE.IN_USE,
    });
    expect(rows.has(COMBO_ID_1)).toBe(true);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('preserves unrelated foreign key errors raised by audit logging', async () => {
    const { service, audit } = setup({ initial: [makeCombo({ id: COMBO_ID_1 })] });
    const error = pgError('23503', 'audit_logs_actor_id_fkey');
    audit.record.mockRejectedValueOnce(error);

    await expect(service.delete(COMBO_ID_1, actor)).rejects.toBe(error);
  });

  it('deletes an unreferenced combo and records combo.delete audit', async () => {
    const { service, rows, recordedAudits } = setup({
      initial: [makeCombo({ id: COMBO_ID_1, code: 'CB-TEMP', name: 'Temporary Combo' })],
    });

    await service.delete(COMBO_ID_1, actor);

    expect(rows.has(COMBO_ID_1)).toBe(false);
    expect(recordedAudits).toHaveLength(1);
    expect(recordedAudits[0]).toMatchObject({
      action: 'combo.delete',
      targetType: 'combo',
      targetId: COMBO_ID_1,
      changes: {
        code: ['CB-TEMP', null],
        name: ['Temporary Combo', null],
        status: ['active', null],
      },
    });
  });
});
