import type { AuthContext } from '@/common/auth';
import type { AuditContext, NewAuditLog } from '@/modules/audit-logs';
import type {
  CinemaConcession,
  CinemaConcessionOffering,
  Concession,
  PublicCinemaConcession,
  UpsertCinemaConcessionInput,
} from '@/modules/concessions/model/concessions.model';
import type { ConcessionsRepository } from '@/modules/concessions/model/concessions.repository';
import type {
  ConcessionCinema,
  ConcessionCinemas,
} from '@/modules/concessions/services/cinema-concessions.service';
import { CinemaConcessionsService } from '@/modules/concessions/services/cinema-concessions.service';
import type { Db } from '@repo/backend/database';
import { transactionRepo } from '@test/support/fakes/transaction';
import type { Knex } from 'knex';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fakeTrx = { __fakeTrx: true } as unknown as Knex.Transaction;

const actor: AuditContext = {
  actorId: '00000000-0000-4000-8000-000000000001',
  ipAddress: '203.0.113.10',
  requestId: 'req-cinema-concession-test',
};

const CINEMA_ID_1 = '00000000-0000-4000-8000-000000000201';
const CINEMA_ID_2 = '00000000-0000-4000-8000-000000000202';
const CONCESSION_ID_1 = '00000000-0000-4000-8000-000000000101';
const CONCESSION_ID_2 = '00000000-0000-4000-8000-000000000102';
const CONCESSION_ID_3 = '00000000-0000-4000-8000-000000000103';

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

function makeCinema(overrides: Partial<ConcessionCinema> = {}): ConcessionCinema {
  return {
    id: overrides.id ?? CINEMA_ID_1,
    status: overrides.status ?? 'active',
  };
}

function makeConcession(overrides: Partial<Concession> = {}): Concession {
  const now = new Date();
  return {
    id: overrides.id ?? CONCESSION_ID_1,
    type: overrides.type ?? 'combo',
    code: overrides.code ?? 'CB-SOLO',
    name: overrides.name ?? 'Concession Solo',
    description:
      overrides.description === undefined ? '1 popcorn + 1 drink' : overrides.description,
    imageUrl:
      overrides.imageUrl === undefined
        ? 'https://cdn.example.com/concessions/solo.png'
        : overrides.imageUrl,
    price: overrides.price ?? 79_000,
    status: overrides.status ?? 'active',
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

function makeCinemaConcession(overrides: Partial<CinemaConcession> = {}): CinemaConcession {
  const now = new Date();
  return {
    cinemaId: overrides.cinemaId ?? CINEMA_ID_1,
    concessionId: overrides.concessionId ?? CONCESSION_ID_1,
    active: overrides.active ?? true,
    priceOverride: overrides.priceOverride === undefined ? null : overrides.priceOverride,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

function offeringKey(cinemaId: string, concessionId: string): string {
  return `${cinemaId}:${concessionId}`;
}

function setup({
  initialCinemas = [makeCinema()],
  initialConcessions = [makeConcession()],
  initialOfferings = [],
}: {
  initialCinemas?: readonly ConcessionCinema[];
  initialConcessions?: readonly Concession[];
  initialOfferings?: readonly CinemaConcession[];
} = {}) {
  const cinemaRows = new Map<string, ConcessionCinema>(
    initialCinemas.map((item) => [item.id, { ...item }]),
  );
  const concessionRows = new Map<string, Concession>(
    initialConcessions.map((item) => [item.id, { ...item }]),
  );
  const offeringRows = new Map<string, CinemaConcession>(
    initialOfferings.map((item) => [offeringKey(item.cinemaId, item.concessionId), { ...item }]),
  );
  const lockOrder: string[] = [];

  const transactionSpy = vi.fn(<T>(work: (trx: Knex.Transaction) => Promise<T>) => work(fakeTrx));
  const fakeDb = { transaction: transactionSpy } as unknown as Db;

  const cinemas: ConcessionCinemas = {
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

  function toOffering(row: CinemaConcession, concession: Concession): CinemaConcessionOffering {
    return {
      ...row,
      type: concession.type,
      code: concession.code,
      name: concession.name,
      description: concession.description,
      imageUrl: concession.imageUrl,
      catalogPrice: concession.price,
      concessionStatus: concession.status,
      effectivePrice: row.priceOverride ?? concession.price,
    };
  }

  const upsertSpy = vi.fn(
    async (
      cinemaId: string,
      concessionId: string,
      input: UpsertCinemaConcessionInput,
    ): Promise<CinemaConcession> => {
      const key = offeringKey(cinemaId, concessionId);
      const existing = offeringRows.get(key);
      const now = new Date();
      // Spread `input` so tests can verify CinemaConcessionsService stripped unwhitelisted keys.
      const saved: CinemaConcession = {
        cinemaId,
        concessionId,
        ...input,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      offeringRows.set(key, saved);
      return { ...saved };
    },
  );

  const repo: Pick<
    ConcessionsRepository,
    | 'lockById'
    | 'listAvailableByCinema'
    | 'listOfferingsByCinema'
    | 'findOffering'
    | 'lockOffering'
    | 'upsertOffering'
    | 'deleteOffering'
  > = {
    async lockById(id, mode = 'update') {
      lockOrder.push(`concession:${id}:${mode}`);
      const found = concessionRows.get(id);
      return found && { ...found };
    },
    async listAvailableByCinema(cinemaId, query) {
      const items: PublicCinemaConcession[] = [];
      for (const row of offeringRows.values()) {
        if (row.cinemaId !== cinemaId || !row.active) continue;
        const concession = concessionRows.get(row.concessionId);
        if (!concession || concession.status !== 'active') continue;
        items.push({
          id: concession.id,
          type: concession.type,
          code: concession.code,
          name: concession.name,
          description: concession.description,
          imageUrl: concession.imageUrl,
          effectivePrice: row.priceOverride ?? concession.price,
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
      const items: CinemaConcessionOffering[] = [];
      for (const row of offeringRows.values()) {
        if (row.cinemaId !== cinemaId) continue;
        const concession = concessionRows.get(row.concessionId);
        if (!concession) continue;
        items.push(toOffering(row, concession));
      }
      items.sort(
        (a, b) => a.code.localeCompare(b.code) || a.concessionId.localeCompare(b.concessionId),
      );
      const start = (query.page - 1) * query.limit;
      return {
        items: items.slice(start, start + query.limit),
        page: query.page,
        limit: query.limit,
        total: items.length,
      };
    },
    async findOffering(cinemaId, concessionId) {
      const row = offeringRows.get(offeringKey(cinemaId, concessionId));
      if (!row) return undefined;
      const concession = concessionRows.get(concessionId);
      return concession ? toOffering({ ...row }, concession) : undefined;
    },
    async lockOffering(cinemaId, concessionId) {
      lockOrder.push(`offering:${cinemaId}:${concessionId}`);
      const found = offeringRows.get(offeringKey(cinemaId, concessionId));
      return found && { ...found };
    },
    upsertOffering: upsertSpy,
    async deleteOffering(cinemaId, concessionId) {
      const key = offeringKey(cinemaId, concessionId);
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

  const service = new CinemaConcessionsService(
    fakeDb,
    transactionRepo(fakeTrx, repo, [
      'listOfferingsByCinema',
      'findOffering',
      'listAvailableByCinema',
    ]) as unknown as ConcessionsRepository,
    cinemas,
    audit,
  );

  return {
    service,
    cinemaRows,
    concessionRows,
    offeringRows,
    lockOrder,
    transactionSpy,
    upsertSpy,
    audit,
    recordedAudits,
  };
}

describe('CinemaConcessionsService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T08:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('priceOverride and public catalog visibility', () => {
    it('distinguishes null (inherits catalog price), 0 (free override), and positive override in public catalog', async () => {
      const concessionInherit = makeConcession({
        id: CONCESSION_ID_1,
        code: 'CB-A',
        price: 79_000,
      });
      const concessionZero = makeConcession({ id: CONCESSION_ID_2, code: 'CB-B', price: 99_000 });
      const concessionCustom = makeConcession({
        id: CONCESSION_ID_3,
        code: 'CB-C',
        price: 120_000,
      });

      const { service } = setup({
        initialCinemas: [makeCinema({ id: CINEMA_ID_1, status: 'active' })],
        initialConcessions: [concessionInherit, concessionZero, concessionCustom],
        initialOfferings: [
          makeCinemaConcession({
            cinemaId: CINEMA_ID_1,
            concessionId: CONCESSION_ID_1,
            priceOverride: null,
          }),
          makeCinemaConcession({
            cinemaId: CINEMA_ID_1,
            concessionId: CONCESSION_ID_2,
            priceOverride: 0,
          }),
          makeCinemaConcession({
            cinemaId: CINEMA_ID_1,
            concessionId: CONCESSION_ID_3,
            priceOverride: 105_000,
          }),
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

    it('hides inactive catalog concessions, inactive cinema offerings, and offerings from other cinemas', async () => {
      const activeConcession = makeConcession({
        id: CONCESSION_ID_1,
        code: 'CB-ACTIVE',
        status: 'active',
      });
      const inactiveConcession = makeConcession({
        id: CONCESSION_ID_2,
        code: 'CB-INACTIVE',
        status: 'inactive',
      });
      const disabledAtCinema = makeConcession({
        id: CONCESSION_ID_3,
        code: 'CB-PAUSED',
        status: 'active',
      });

      const { service } = setup({
        initialCinemas: [
          makeCinema({ id: CINEMA_ID_1, status: 'active' }),
          makeCinema({ id: CINEMA_ID_2, status: 'active' }),
        ],
        initialConcessions: [activeConcession, inactiveConcession, disabledAtCinema],
        initialOfferings: [
          makeCinemaConcession({
            cinemaId: CINEMA_ID_1,
            concessionId: CONCESSION_ID_1,
            active: true,
          }),
          makeCinemaConcession({
            cinemaId: CINEMA_ID_1,
            concessionId: CONCESSION_ID_2,
            active: true,
          }),
          makeCinemaConcession({
            cinemaId: CINEMA_ID_1,
            concessionId: CONCESSION_ID_3,
            active: false,
          }),
          makeCinemaConcession({
            cinemaId: CINEMA_ID_2,
            concessionId: CONCESSION_ID_3,
            active: true,
          }),
        ],
      });

      const page = await service.listPublic(CINEMA_ID_1, { page: 1, limit: 20 });
      expect(page.items.map((item) => item.code)).toEqual(['CB-ACTIVE']);
    });

    it.each(['draft', 'inactive', 'closed'] as const)(
      'rejects public catalog requests when cinema is %s or missing with 404 CONCESSION.NOT_FOUND',
      async (status) => {
        const { service } = setup({
          initialCinemas: [makeCinema({ id: CINEMA_ID_1, status })],
        });

        await expect(service.listPublic(CINEMA_ID_1, { page: 1, limit: 20 })).rejects.toMatchObject(
          {
            code: 'CONCESSION.NOT_FOUND',
          },
        );
        await expect(service.listPublic(CINEMA_ID_2, { page: 1, limit: 20 })).rejects.toMatchObject(
          {
            code: 'CONCESSION.NOT_FOUND',
          },
        );
      },
    );
  });

  describe('upsert (idempotent PUT), locking, and audit logs', () => {
    it('locks cinema -> concession -> offering in order, strips unwhitelisted fields, and is idempotent on repeat PUT', async () => {
      const { service, offeringRows, lockOrder, upsertSpy, recordedAudits } = setup({
        initialCinemas: [makeCinema({ id: CINEMA_ID_1 })],
        initialConcessions: [makeConcession({ id: CONCESSION_ID_1, price: 89_000 })],
      });

      const created = await service.upsert(
        CINEMA_ID_1,
        CONCESSION_ID_1,
        {
          active: true,
          priceOverride: null,
          ...({ cinemaId: CINEMA_ID_2, effectivePrice: 1 } as Record<string, unknown>),
        } as UpsertCinemaConcessionInput,
        { auth: adminAuth, actor },
      );

      expect(upsertSpy).toHaveBeenCalledWith(CINEMA_ID_1, CONCESSION_ID_1, {
        active: true,
        priceOverride: null,
      });
      expect(lockOrder).toEqual([
        `cinema:${CINEMA_ID_1}:update`,
        `concession:${CONCESSION_ID_1}:share`,
        `offering:${CINEMA_ID_1}:${CONCESSION_ID_1}`,
      ]);
      expect(created).toMatchObject({
        cinemaId: CINEMA_ID_1,
        concessionId: CONCESSION_ID_1,
        catalogPrice: 89_000,
        priceOverride: null,
        effectivePrice: 89_000,
        active: true,
      });

      // Repeat identical PUT -> no duplicate row, no redundant audit entry
      vi.advanceTimersByTime(5_000);
      const repeated = await service.upsert(
        CINEMA_ID_1,
        CONCESSION_ID_1,
        { active: true, priceOverride: null },
        { auth: adminAuth, actor },
      );
      expect(offeringRows.size).toBe(1);
      expect(repeated.effectivePrice).toBe(89_000);
      expect(recordedAudits).toHaveLength(1);

      // Update override from null -> 0 (valid zero override)
      vi.advanceTimersByTime(5_000);
      const zeroed = await service.upsert(
        CINEMA_ID_1,
        CONCESSION_ID_1,
        { active: true, priceOverride: 0 },
        { auth: adminAuth, actor },
      );
      expect(zeroed.priceOverride).toBe(0);
      expect(zeroed.effectivePrice).toBe(0);
      expect(offeringRows.size).toBe(1);

      expect(recordedAudits).toEqual([
        {
          ...actor,
          action: 'cinema_concession.create',
          targetType: 'cinema_concession',
          targetKey: `${CINEMA_ID_1}:${CONCESSION_ID_1}`,
          cinemaId: CINEMA_ID_1,
          changes: {
            active: [null, true],
          },
        },
        {
          ...actor,
          action: 'cinema_concession.update',
          targetType: 'cinema_concession',
          targetKey: `${CINEMA_ID_1}:${CONCESSION_ID_1}`,
          cinemaId: CINEMA_ID_1,
          changes: {
            priceOverride: [null, 0],
          },
        },
      ]);
    });

    it('rejects configuring or deleting offerings on a closed cinema with 422 CONCESSION.CINEMA_CLOSED', async () => {
      const { service, audit } = setup({
        initialCinemas: [makeCinema({ id: CINEMA_ID_1, status: 'closed' })],
        initialConcessions: [makeConcession({ id: CONCESSION_ID_1 })],
        initialOfferings: [
          makeCinemaConcession({ cinemaId: CINEMA_ID_1, concessionId: CONCESSION_ID_1 }),
        ],
      });

      await expect(
        service.upsert(
          CINEMA_ID_1,
          CONCESSION_ID_1,
          { active: false, priceOverride: null },
          { auth: adminAuth, actor },
        ),
      ).rejects.toMatchObject({ code: 'CONCESSION.CINEMA_CLOSED' });

      await expect(
        service.delete(CINEMA_ID_1, CONCESSION_ID_1, { auth: adminAuth, actor }),
      ).rejects.toMatchObject({ code: 'CONCESSION.CINEMA_CLOSED' });

      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('scope, existence checks, and delete behavior', () => {
    it('enforces cinema scope for staff and returns 404 CONCESSION.NOT_FOUND for out-of-scope or missing resources', async () => {
      const { service, transactionSpy } = setup({
        initialCinemas: [
          makeCinema({ id: CINEMA_ID_1, status: 'inactive' }),
          makeCinema({ id: CINEMA_ID_2, status: 'active' }),
        ],
        initialConcessions: [
          makeConcession({ id: CONCESSION_ID_1, status: 'inactive', price: 60_000 }),
        ],
        initialOfferings: [
          makeCinemaConcession({
            cinemaId: CINEMA_ID_1,
            concessionId: CONCESSION_ID_1,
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
        concessionId: CONCESSION_ID_1,
        effectivePrice: 0,
        active: false,
        concessionStatus: 'inactive',
      });

      const inScopeItem = await service.get(CINEMA_ID_1, CONCESSION_ID_1, staffAuth(CINEMA_ID_1));
      expect(inScopeItem.effectivePrice).toBe(0);

      // Staff assigned to CINEMA_ID_2 gets 404 when probing CINEMA_ID_1
      await expect(
        service.list(CINEMA_ID_1, { page: 1, limit: 20 }, staffAuth(CINEMA_ID_2)),
      ).rejects.toMatchObject({ code: 'CONCESSION.NOT_FOUND' });
      await expect(
        service.get(CINEMA_ID_1, CONCESSION_ID_1, staffAuth(CINEMA_ID_2)),
      ).rejects.toMatchObject({ code: 'CONCESSION.NOT_FOUND' });
      await expect(
        service.upsert(
          CINEMA_ID_1,
          CONCESSION_ID_1,
          { active: true, priceOverride: null },
          { auth: staffAuth(CINEMA_ID_2), actor },
        ),
      ).rejects.toMatchObject({ code: 'CONCESSION.NOT_FOUND' });
      expect(transactionSpy).not.toHaveBeenCalled();

      // Missing concession or missing offering returns 404 CONCESSION.NOT_FOUND
      await expect(service.get(CINEMA_ID_1, CONCESSION_ID_2, adminAuth)).rejects.toMatchObject({
        code: 'CONCESSION.NOT_FOUND',
      });
      await expect(
        service.upsert(
          CINEMA_ID_1,
          CONCESSION_ID_2,
          { active: true, priceOverride: null },
          { auth: adminAuth, actor },
        ),
      ).rejects.toMatchObject({ code: 'CONCESSION.NOT_FOUND' });
    });

    it('deletes only the cinema offering without deleting the catalog concession', async () => {
      const { service, concessionRows, offeringRows, recordedAudits } = setup({
        initialCinemas: [makeCinema({ id: CINEMA_ID_1 }), makeCinema({ id: CINEMA_ID_2 })],
        initialConcessions: [makeConcession({ id: CONCESSION_ID_1 })],
        initialOfferings: [
          makeCinemaConcession({
            cinemaId: CINEMA_ID_1,
            concessionId: CONCESSION_ID_1,
            active: true,
            priceOverride: 55_000,
          }),
          makeCinemaConcession({
            cinemaId: CINEMA_ID_2,
            concessionId: CONCESSION_ID_1,
            active: true,
            priceOverride: null,
          }),
        ],
      });

      await service.delete(CINEMA_ID_1, CONCESSION_ID_1, { auth: adminAuth, actor });

      expect(offeringRows.has(offeringKey(CINEMA_ID_1, CONCESSION_ID_1))).toBe(false);
      expect(concessionRows.has(CONCESSION_ID_1)).toBe(true);
      expect(recordedAudits).toEqual([
        {
          ...actor,
          action: 'cinema_concession.delete',
          targetType: 'cinema_concession',
          targetKey: `${CINEMA_ID_1}:${CONCESSION_ID_1}`,
          cinemaId: CINEMA_ID_1,
          changes: {
            active: [true, null],
            priceOverride: [55_000, null],
          },
        },
      ]);

      // Deleting again returns 404
      await expect(
        service.delete(CINEMA_ID_1, CONCESSION_ID_1, { auth: adminAuth, actor }),
      ).rejects.toMatchObject({
        code: 'CONCESSION.NOT_FOUND',
      });

      expect(offeringRows.has(offeringKey(CINEMA_ID_2, CONCESSION_ID_1))).toBe(true);
      expect(recordedAudits).toHaveLength(1);
    });
  });
});
