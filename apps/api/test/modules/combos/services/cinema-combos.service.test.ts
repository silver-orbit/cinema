import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/common/auth';
import type { AuditContext, NewAuditLog } from '@/modules/audit-logs';
import { COMBO_ERROR_CODE } from '@/modules/combos/combos.errors';
import type {
  CinemaCombo,
  CinemaComboOffering,
  Combo,
  PublicCinemaCombo,
  UpsertCinemaComboInput,
} from '@/modules/combos/model/combos.model';
import type { CombosRepository } from '@/modules/combos/model/combos.repository';
import type { ComboCinema, ComboCinemas } from '@/modules/combos/services/cinema-reader';
import { CinemaCombosService } from '@/modules/combos/services/cinema-combos.service';

const fakeTrx = { __fakeTrx: true } as unknown as Knex.Transaction;

const actor: AuditContext = {
  actorId: '00000000-0000-4000-8000-000000000001',
  ipAddress: '203.0.113.10',
  requestId: 'req-cinema-combo-test',
};

const CINEMA_ID_1 = '00000000-0000-4000-8000-000000000201';
const CINEMA_ID_2 = '00000000-0000-4000-8000-000000000202';
const COMBO_ID_1 = '00000000-0000-4000-8000-000000000101';
const COMBO_ID_2 = '00000000-0000-4000-8000-000000000102';
const COMBO_ID_3 = '00000000-0000-4000-8000-000000000103';

const adminAuth: AuthContext = {
  userId: actor.actorId,
  sessionId: '00000000-0000-4000-8000-000000000010',
  role: 'admin',
};

function staffAuth(cinemaId: string): AuthContext {
  return {
    userId: '00000000-0000-4000-8000-000000000002',
    sessionId: '00000000-0000-4000-8000-000000000020',
    role: 'staff',
    cinemaId,
  };
}

function makeCinema(overrides: Partial<ComboCinema> = {}): ComboCinema {
  return {
    id: overrides.id ?? CINEMA_ID_1,
    status: overrides.status ?? 'active',
  };
}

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

function makeCinemaCombo(overrides: Partial<CinemaCombo> = {}): CinemaCombo {
  const now = new Date();
  return {
    cinemaId: overrides.cinemaId ?? CINEMA_ID_1,
    comboId: overrides.comboId ?? COMBO_ID_1,
    active: overrides.active ?? true,
    priceOverride: overrides.priceOverride === undefined ? null : overrides.priceOverride,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

function offeringKey(cinemaId: string, comboId: string): string {
  return `${cinemaId}:${comboId}`;
}

function pgError(code: string, constraint: string): Error & { code: string; constraint: string } {
  return Object.assign(new Error(`${code}: ${constraint}`), { code, constraint });
}

function setup({
  initialCinemas = [makeCinema()],
  initialCombos = [makeCombo()],
  initialOfferings = [],
  referencedOfferings = new Set<string>(),
}: {
  initialCinemas?: readonly ComboCinema[];
  initialCombos?: readonly Combo[];
  initialOfferings?: readonly CinemaCombo[];
  referencedOfferings?: ReadonlySet<string>;
} = {}) {
  const cinemaRows = new Map<string, ComboCinema>(
    initialCinemas.map((item) => [item.id, { ...item }]),
  );
  const comboRows = new Map<string, Combo>(initialCombos.map((item) => [item.id, { ...item }]));
  const offeringRows = new Map<string, CinemaCombo>(
    initialOfferings.map((item) => [offeringKey(item.cinemaId, item.comboId), { ...item }]),
  );
  const lockOrder: string[] = [];

  const transactionSpy = vi.fn(<T>(work: (trx: Knex.Transaction) => Promise<T>) => work(fakeTrx));
  const fakeDb = { transaction: transactionSpy } as unknown as Db;

  const cinemas: ComboCinemas = {
    async findById(id) {
      const found = cinemaRows.get(id);
      return found && { ...found };
    },
    async lockById(_trx, id, mode = 'update') {
      lockOrder.push(`cinema:${id}:${mode}`);
      const found = cinemaRows.get(id);
      return found && { ...found };
    },
  };

  function toOffering(row: CinemaCombo, combo: Combo): CinemaComboOffering {
    return {
      ...row,
      code: combo.code,
      name: combo.name,
      description: combo.description,
      imageUrl: combo.imageUrl,
      catalogPrice: combo.price,
      comboStatus: combo.status,
      effectivePrice: row.priceOverride ?? combo.price,
    };
  }

  const upsertSpy = vi.fn(
    async (
      _trx: Knex.Transaction,
      cinemaId: string,
      comboId: string,
      input: UpsertCinemaComboInput,
    ): Promise<CinemaCombo> => {
      const key = offeringKey(cinemaId, comboId);
      const existing = offeringRows.get(key);
      const now = new Date();
      // Spread `input` so tests can verify CinemaCombosService stripped unwhitelisted keys.
      const saved: CinemaCombo = {
        cinemaId,
        comboId,
        ...input,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      offeringRows.set(key, saved);
      return { ...saved };
    },
  );

  const repo: Pick<
    CombosRepository,
    | 'lockById'
    | 'listAvailableByCinema'
    | 'listOfferingsByCinema'
    | 'findOffering'
    | 'lockOffering'
    | 'upsertOffering'
    | 'deleteOffering'
  > = {
    async lockById(_trx, id, mode = 'update') {
      lockOrder.push(`combo:${id}:${mode}`);
      const found = comboRows.get(id);
      return found && { ...found };
    },
    async listAvailableByCinema(cinemaId, query) {
      const items: PublicCinemaCombo[] = [];
      for (const row of offeringRows.values()) {
        if (row.cinemaId !== cinemaId || !row.active) continue;
        const combo = comboRows.get(row.comboId);
        if (!combo || combo.status !== 'active') continue;
        items.push({
          id: combo.id,
          code: combo.code,
          name: combo.name,
          description: combo.description,
          imageUrl: combo.imageUrl,
          effectivePrice: row.priceOverride ?? combo.price,
        });
      }
      items.sort((a, b) => a.code.localeCompare(b.code) || a.id.localeCompare(b.id));
      const start = (query.page - 1) * query.limit;
      return {
        items: items.slice(start, start + query.limit),
        page: query.page,
        limit: query.limit,
        total: items.length,
      };
    },
    async listOfferingsByCinema(cinemaId, query) {
      const items: CinemaComboOffering[] = [];
      for (const row of offeringRows.values()) {
        if (row.cinemaId !== cinemaId) continue;
        const combo = comboRows.get(row.comboId);
        if (!combo) continue;
        items.push(toOffering(row, combo));
      }
      items.sort((a, b) => a.code.localeCompare(b.code) || a.comboId.localeCompare(b.comboId));
      const start = (query.page - 1) * query.limit;
      return {
        items: items.slice(start, start + query.limit),
        page: query.page,
        limit: query.limit,
        total: items.length,
      };
    },
    async findOffering(cinemaId, comboId) {
      const row = offeringRows.get(offeringKey(cinemaId, comboId));
      if (!row) return undefined;
      const combo = comboRows.get(comboId);
      return combo ? toOffering({ ...row }, combo) : undefined;
    },
    async lockOffering(_trx, cinemaId, comboId) {
      lockOrder.push(`offering:${cinemaId}:${comboId}`);
      const found = offeringRows.get(offeringKey(cinemaId, comboId));
      return found && { ...found };
    },
    upsertOffering: upsertSpy,
    async deleteOffering(_trx, cinemaId, comboId) {
      const key = offeringKey(cinemaId, comboId);
      if (referencedOfferings.has(key)) {
        throw pgError('23503', 'booking_combos_cinema_combo_fkey');
      }
      offeringRows.delete(key);
    },
  };

  const recordedAudits: NewAuditLog[] = [];
  const audit = {
    record: vi.fn(async (trx: Knex.Transaction, entry: NewAuditLog) => {
      expect(trx).toBe(fakeTrx);
      recordedAudits.push(entry);
    }),
  };

  const service = new CinemaCombosService(
    fakeDb,
    repo as unknown as CombosRepository,
    cinemas,
    audit,
  );

  return {
    service,
    cinemaRows,
    comboRows,
    offeringRows,
    lockOrder,
    transactionSpy,
    upsertSpy,
    audit,
    recordedAudits,
  };
}

describe('CinemaCombosService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T08:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('priceOverride and public catalog visibility', () => {
    it('distinguishes null (inherits catalog price), 0 (free override), and positive override in public catalog', async () => {
      const comboInherit = makeCombo({ id: COMBO_ID_1, code: 'CB-A', price: 79_000 });
      const comboZero = makeCombo({ id: COMBO_ID_2, code: 'CB-B', price: 99_000 });
      const comboCustom = makeCombo({ id: COMBO_ID_3, code: 'CB-C', price: 120_000 });

      const { service } = setup({
        initialCinemas: [makeCinema({ id: CINEMA_ID_1, status: 'active' })],
        initialCombos: [comboInherit, comboZero, comboCustom],
        initialOfferings: [
          makeCinemaCombo({ cinemaId: CINEMA_ID_1, comboId: COMBO_ID_1, priceOverride: null }),
          makeCinemaCombo({ cinemaId: CINEMA_ID_1, comboId: COMBO_ID_2, priceOverride: 0 }),
          makeCinemaCombo({ cinemaId: CINEMA_ID_1, comboId: COMBO_ID_3, priceOverride: 105_000 }),
        ],
      });

      const page = await service.listPublic(CINEMA_ID_1, { page: 1, limit: 20 });
      expect(page.total).toBe(3);
      expect(
        page.items.map((item) => ({ code: item.code, effectivePrice: item.effectivePrice })),
      ).toEqual([
        { code: 'CB-A', effectivePrice: 79_000 },
        { code: 'CB-B', effectivePrice: 0 },
        { code: 'CB-C', effectivePrice: 105_000 },
      ]);
    });

    it('hides inactive catalog combos, inactive cinema offerings, and offerings from other cinemas', async () => {
      const activeCombo = makeCombo({ id: COMBO_ID_1, code: 'CB-ACTIVE', status: 'active' });
      const inactiveCombo = makeCombo({ id: COMBO_ID_2, code: 'CB-INACTIVE', status: 'inactive' });
      const disabledAtCinema = makeCombo({ id: COMBO_ID_3, code: 'CB-PAUSED', status: 'active' });

      const { service } = setup({
        initialCinemas: [
          makeCinema({ id: CINEMA_ID_1, status: 'active' }),
          makeCinema({ id: CINEMA_ID_2, status: 'active' }),
        ],
        initialCombos: [activeCombo, inactiveCombo, disabledAtCinema],
        initialOfferings: [
          makeCinemaCombo({ cinemaId: CINEMA_ID_1, comboId: COMBO_ID_1, active: true }),
          makeCinemaCombo({ cinemaId: CINEMA_ID_1, comboId: COMBO_ID_2, active: true }),
          makeCinemaCombo({ cinemaId: CINEMA_ID_1, comboId: COMBO_ID_3, active: false }),
          makeCinemaCombo({ cinemaId: CINEMA_ID_2, comboId: COMBO_ID_3, active: true }),
        ],
      });

      const page = await service.listPublic(CINEMA_ID_1, { page: 1, limit: 20 });
      expect(page.items.map((item) => item.code)).toEqual(['CB-ACTIVE']);
    });

    it.each(['draft', 'inactive', 'closed'] as const)(
      'rejects public catalog requests when cinema is %s or missing with 404 COMBO.NOT_FOUND',
      async (status) => {
        const { service } = setup({
          initialCinemas: [makeCinema({ id: CINEMA_ID_1, status })],
        });

        await expect(service.listPublic(CINEMA_ID_1, { page: 1, limit: 20 })).rejects.toMatchObject(
          {
            code: COMBO_ERROR_CODE.NOT_FOUND,
          },
        );
        await expect(service.listPublic(CINEMA_ID_2, { page: 1, limit: 20 })).rejects.toMatchObject(
          {
            code: COMBO_ERROR_CODE.NOT_FOUND,
          },
        );
      },
    );
  });

  describe('upsert (idempotent PUT), locking, and audit logs', () => {
    it('locks cinema -> combo -> offering in order, strips unwhitelisted fields, and is idempotent on repeat PUT', async () => {
      const { service, offeringRows, lockOrder, upsertSpy, recordedAudits } = setup({
        initialCinemas: [makeCinema({ id: CINEMA_ID_1 })],
        initialCombos: [makeCombo({ id: COMBO_ID_1, price: 89_000 })],
      });

      const created = await service.upsert(
        CINEMA_ID_1,
        COMBO_ID_1,
        {
          active: true,
          priceOverride: null,
          ...({ cinemaId: CINEMA_ID_2, effectivePrice: 1 } as Record<string, unknown>),
        } as UpsertCinemaComboInput,
        adminAuth,
        actor,
      );

      expect(upsertSpy).toHaveBeenCalledWith(fakeTrx, CINEMA_ID_1, COMBO_ID_1, {
        active: true,
        priceOverride: null,
      });
      expect(lockOrder).toEqual([
        `cinema:${CINEMA_ID_1}:share`,
        `combo:${COMBO_ID_1}:share`,
        `offering:${CINEMA_ID_1}:${COMBO_ID_1}`,
      ]);
      expect(created).toMatchObject({
        cinemaId: CINEMA_ID_1,
        comboId: COMBO_ID_1,
        catalogPrice: 89_000,
        priceOverride: null,
        effectivePrice: 89_000,
        active: true,
      });

      // Repeat identical PUT -> no duplicate row, no redundant audit entry
      vi.advanceTimersByTime(5_000);
      const repeated = await service.upsert(
        CINEMA_ID_1,
        COMBO_ID_1,
        { active: true, priceOverride: null },
        adminAuth,
        actor,
      );
      expect(offeringRows.size).toBe(1);
      expect(repeated.effectivePrice).toBe(89_000);
      expect(recordedAudits).toHaveLength(1);

      // Update override from null -> 0 (valid zero override)
      vi.advanceTimersByTime(5_000);
      const zeroed = await service.upsert(
        CINEMA_ID_1,
        COMBO_ID_1,
        { active: true, priceOverride: 0 },
        adminAuth,
        actor,
      );
      expect(zeroed.priceOverride).toBe(0);
      expect(zeroed.effectivePrice).toBe(0);
      expect(offeringRows.size).toBe(1);

      expect(recordedAudits).toEqual([
        {
          ...actor,
          action: 'cinema_combo.create',
          targetType: 'cinema_combo',
          targetKey: `${CINEMA_ID_1}:${COMBO_ID_1}`,
          cinemaId: CINEMA_ID_1,
          changes: {
            active: [null, true],
          },
        },
        {
          ...actor,
          action: 'cinema_combo.update',
          targetType: 'cinema_combo',
          targetKey: `${CINEMA_ID_1}:${COMBO_ID_1}`,
          cinemaId: CINEMA_ID_1,
          changes: {
            priceOverride: [null, 0],
          },
        },
      ]);
    });

    it('rejects configuring or deleting offerings on a closed cinema with 422 COMBO.CINEMA_CLOSED', async () => {
      const { service, audit } = setup({
        initialCinemas: [makeCinema({ id: CINEMA_ID_1, status: 'closed' })],
        initialCombos: [makeCombo({ id: COMBO_ID_1 })],
        initialOfferings: [makeCinemaCombo({ cinemaId: CINEMA_ID_1, comboId: COMBO_ID_1 })],
      });

      await expect(
        service.upsert(
          CINEMA_ID_1,
          COMBO_ID_1,
          { active: false, priceOverride: null },
          adminAuth,
          actor,
        ),
      ).rejects.toMatchObject({ code: COMBO_ERROR_CODE.CINEMA_CLOSED });

      await expect(service.delete(CINEMA_ID_1, COMBO_ID_1, adminAuth, actor)).rejects.toMatchObject(
        { code: COMBO_ERROR_CODE.CINEMA_CLOSED },
      );

      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('scope, existence checks, and delete behavior', () => {
    it('enforces cinema scope for staff and returns 404 COMBO.NOT_FOUND for out-of-scope or missing resources', async () => {
      const { service, transactionSpy } = setup({
        initialCinemas: [
          makeCinema({ id: CINEMA_ID_1, status: 'inactive' }),
          makeCinema({ id: CINEMA_ID_2, status: 'active' }),
        ],
        initialCombos: [makeCombo({ id: COMBO_ID_1, status: 'inactive', price: 60_000 })],
        initialOfferings: [
          makeCinemaCombo({
            cinemaId: CINEMA_ID_1,
            comboId: COMBO_ID_1,
            active: false,
            priceOverride: 0,
          }),
        ],
      });

      // Staff assigned to CINEMA_ID_1 can read inactive offerings in their own cinema
      const inScopeList = await service.list(
        CINEMA_ID_1,
        { page: 1, limit: 20 },
        staffAuth(CINEMA_ID_1),
      );
      expect(inScopeList.items).toHaveLength(1);
      expect(inScopeList.items[0]).toMatchObject({
        cinemaId: CINEMA_ID_1,
        comboId: COMBO_ID_1,
        effectivePrice: 0,
        active: false,
        comboStatus: 'inactive',
      });

      const inScopeItem = await service.get(CINEMA_ID_1, COMBO_ID_1, staffAuth(CINEMA_ID_1));
      expect(inScopeItem.effectivePrice).toBe(0);

      // Staff assigned to CINEMA_ID_2 gets 404 when probing CINEMA_ID_1
      await expect(
        service.list(CINEMA_ID_1, { page: 1, limit: 20 }, staffAuth(CINEMA_ID_2)),
      ).rejects.toMatchObject({ code: COMBO_ERROR_CODE.NOT_FOUND });
      await expect(
        service.get(CINEMA_ID_1, COMBO_ID_1, staffAuth(CINEMA_ID_2)),
      ).rejects.toMatchObject({ code: COMBO_ERROR_CODE.NOT_FOUND });
      await expect(
        service.upsert(
          CINEMA_ID_1,
          COMBO_ID_1,
          { active: true, priceOverride: null },
          staffAuth(CINEMA_ID_2),
          actor,
        ),
      ).rejects.toMatchObject({ code: COMBO_ERROR_CODE.NOT_FOUND });
      expect(transactionSpy).not.toHaveBeenCalled();

      // Missing combo or missing offering returns 404 COMBO.NOT_FOUND
      await expect(service.get(CINEMA_ID_1, COMBO_ID_2, adminAuth)).rejects.toMatchObject({
        code: COMBO_ERROR_CODE.NOT_FOUND,
      });
      await expect(
        service.upsert(
          CINEMA_ID_1,
          COMBO_ID_2,
          { active: true, priceOverride: null },
          adminAuth,
          actor,
        ),
      ).rejects.toMatchObject({ code: COMBO_ERROR_CODE.NOT_FOUND });
    });

    it('deletes only the cinema offering without deleting the catalog combo, and maps FK 23503 to 409 COMBO.IN_USE', async () => {
      const { service, comboRows, offeringRows, recordedAudits } = setup({
        initialCinemas: [makeCinema({ id: CINEMA_ID_1 }), makeCinema({ id: CINEMA_ID_2 })],
        initialCombos: [makeCombo({ id: COMBO_ID_1 })],
        initialOfferings: [
          makeCinemaCombo({
            cinemaId: CINEMA_ID_1,
            comboId: COMBO_ID_1,
            active: true,
            priceOverride: 55_000,
          }),
          makeCinemaCombo({
            cinemaId: CINEMA_ID_2,
            comboId: COMBO_ID_1,
            active: true,
            priceOverride: null,
          }),
        ],
        referencedOfferings: new Set([offeringKey(CINEMA_ID_2, COMBO_ID_1)]),
      });

      await service.delete(CINEMA_ID_1, COMBO_ID_1, adminAuth, actor);

      expect(offeringRows.has(offeringKey(CINEMA_ID_1, COMBO_ID_1))).toBe(false);
      expect(comboRows.has(COMBO_ID_1)).toBe(true);
      expect(recordedAudits).toEqual([
        {
          ...actor,
          action: 'cinema_combo.delete',
          targetType: 'cinema_combo',
          targetKey: `${CINEMA_ID_1}:${COMBO_ID_1}`,
          cinemaId: CINEMA_ID_1,
          changes: {
            active: [true, null],
            priceOverride: [55_000, null],
          },
        },
      ]);

      // Deleting again returns 404
      await expect(service.delete(CINEMA_ID_1, COMBO_ID_1, adminAuth, actor)).rejects.toMatchObject(
        {
          code: COMBO_ERROR_CODE.NOT_FOUND,
        },
      );

      // Deleting a referenced offering maps 23503 to 409 COMBO.IN_USE
      await expect(service.delete(CINEMA_ID_2, COMBO_ID_1, adminAuth, actor)).rejects.toMatchObject(
        {
          code: COMBO_ERROR_CODE.IN_USE,
        },
      );
      expect(recordedAudits).toHaveLength(1);
    });
  });
});
