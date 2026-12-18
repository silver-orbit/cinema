import { randomUUID } from 'node:crypto';
import { ForbiddenException } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/common/auth';
import type { AuditContext, NewAuditLog } from '@/modules/audit-logs';
import { CINEMA_ERROR_CODE } from '@/modules/cinemas/cinemas.errors';
import type {
  Cinema,
  CinemaStatus,
  ListCinemasParams,
  NewCinema,
} from '@/modules/cinemas/model/cinemas.model';
import type { CinemasRepository } from '@/modules/cinemas/model/cinemas.repository';
import type { CinemaEmployees } from '@/modules/cinemas/services/cinema-employees';
import { CinemasService } from '@/modules/cinemas/services/cinemas.service';
import type { CinemaShowtimeUsage } from '@/modules/cinemas/services/showtime-usage';
import type { ShowtimeUsage } from '@/modules/showtimes';

const fakeTrx = { __fakeTrx: true } as unknown as Knex.Transaction;
const fakeDb = {
  transaction: <T>(work: (trx: Knex.Transaction) => Promise<T>) => work(fakeTrx),
} as unknown as Db;

const actor: AuditContext = {
  actorId: '00000000-0000-4000-8000-000000000001',
  ipAddress: '203.0.113.10',
  requestId: 'req-cinema-test',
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
    status: overrides.status ?? 'draft',
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

function pgError(code: string, constraint: string): Error & { code: string; constraint: string } {
  return Object.assign(new Error(`${code}: ${constraint}`), { code, constraint });
}

function setup({
  initial = [],
  usages = new Map<string, ShowtimeUsage>(),
  assignedEmployees = new Set<string>(),
  deleteConstraint,
}: {
  initial?: readonly Cinema[];
  usages?: Map<string, ShowtimeUsage>;
  assignedEmployees?: ReadonlySet<string>;
  deleteConstraint?: string;
} = {}) {
  const rows = new Map<string, Cinema>(initial.map((item) => [item.id, { ...item }]));
  let lastListQuery: ListCinemasParams | undefined;

  const repo: Pick<
    CinemasRepository,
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
      lastListQuery = query;
      const items = [...rows.values()].filter((c) => !query.cinemaId || c.id === query.cinemaId);
      return { items, page: query.page, limit: query.limit, total: items.length };
    },
    async create(_trx, input: NewCinema) {
      for (const existing of rows.values()) {
        if (existing.slug === input.slug) {
          throw pgError('23505', 'cinemas_slug_key');
        }
      }
      const created = makeCinema({
        ...input,
        phone: input.phone ?? null,
        status: 'draft',
      });
      rows.set(created.id, created);
      return { ...created };
    },
    async update(_trx, id, changes) {
      const current = rows.get(id)!;
      if (changes.slug !== undefined) {
        for (const existing of rows.values()) {
          if (existing.id !== id && existing.slug === changes.slug) {
            throw pgError('23505', 'cinemas_slug_key');
          }
        }
      }
      const updated: Cinema = {
        ...current,
        ...(changes.name !== undefined ? { name: changes.name } : {}),
        ...(changes.slug !== undefined ? { slug: changes.slug } : {}),
        ...(changes.streetAddress !== undefined ? { streetAddress: changes.streetAddress } : {}),
        ...(changes.ward !== undefined ? { ward: changes.ward } : {}),
        ...(changes.province !== undefined ? { province: changes.province } : {}),
        ...(changes.phone !== undefined ? { phone: changes.phone } : {}),
        ...(changes.status !== undefined ? { status: changes.status } : {}),
        updatedAt: new Date('2026-12-16T01:00:00.000Z'),
      };
      rows.set(id, updated);
      return { ...updated };
    },
    async delete(_trx, id) {
      if (deleteConstraint) {
        throw pgError('23503', deleteConstraint);
      }
      rows.delete(id);
    },
  };

  const showtimeUsage: CinemaShowtimeUsage = {
    with() {
      return showtimeUsage;
    },
    async byCinemaIds(ids) {
      const result = new Map<string, ShowtimeUsage>();
      for (const id of ids) {
        const usage = usages.get(id);
        if (usage) result.set(id, usage);
      }
      return result;
    },
  };

  const employees: CinemaEmployees = {
    with() {
      return employees;
    },
    async assignedCinemaIds(ids) {
      return new Set(ids.filter((id) => assignedEmployees.has(id)));
    },
  };

  const recordedAudits: NewAuditLog[] = [];
  const audit = {
    record: vi.fn(async (_trx: Knex.Transaction, log: NewAuditLog) => {
      recordedAudits.push(log);
    }),
  };

  const service = new CinemasService(
    fakeDb,
    repo as unknown as CinemasRepository,
    showtimeUsage,
    employees,
    audit,
  );

  return {
    rows,
    audit,
    recordedAudits,
    getLastListQuery: () => lastListQuery,
    service,
  };
}

describe('CinemasService', () => {
  it('creates a draft cinema and records cinema.create audit log', async () => {
    const { service, recordedAudits } = setup();

    const created = await service.create(
      {
        name: 'CTS Landmark',
        slug: 'cts-landmark',
        streetAddress: '720A Dien Bien Phu',
        ward: 'Vinhomes Tan Cang',
        province: 'Ho Chi Minh',
      },
      actor,
    );

    expect(created.status).toBe('draft');
    expect(created.phone).toBeNull();
    expect(recordedAudits).toEqual([
      expect.objectContaining({
        actorId: actor.actorId,
        action: 'cinema.create',
        targetType: 'cinema',
        targetId: created.id,
      }),
    ]);
  });

  it('maps duplicate slug on create and update to 409 CINEMA.SLUG_TAKEN', async () => {
    const existing = makeCinema({ slug: 'cts-center' });
    const other = makeCinema({ slug: 'cts-west' });
    const { service } = setup({ initial: [existing, other] });

    await expect(
      service.create(
        {
          name: 'Another',
          slug: 'cts-center',
          streetAddress: '1 Le Loi',
          ward: 'Ben Nghe',
          province: 'Ho Chi Minh',
        },
        actor,
      ),
    ).rejects.toMatchObject({
      code: CINEMA_ERROR_CODE.SLUG_TAKEN,
      details: [expect.objectContaining({ field: 'slug' })],
    });

    await expect(service.update(other.id, { slug: 'cts-center' }, actor)).rejects.toMatchObject({
      code: CINEMA_ERROR_CODE.SLUG_TAKEN,
      details: [expect.objectContaining({ field: 'slug' })],
    });
  });

  it('rejects any update on a closed cinema with 422 CINEMA.CLOSED', async () => {
    const closed = makeCinema({ status: 'closed' });
    const { service, audit } = setup({ initial: [closed] });

    await expect(service.update(closed.id, { name: 'Reopened' }, actor)).rejects.toMatchObject({
      code: CINEMA_ERROR_CODE.CLOSED,
    });
    await expect(service.update(closed.id, { status: 'active' }, actor)).rejects.toMatchObject({
      code: CINEMA_ERROR_CODE.CLOSED,
    });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects invalid status jumps such as draft → closed and active → closed with 422 CINEMA.INVALID_STATUS_TRANSITION', async () => {
    const draft = makeCinema({ status: 'draft' });
    const active = makeCinema({ status: 'active' });
    const { service, rows, audit } = setup({ initial: [draft, active] });

    await expect(service.update(draft.id, { status: 'closed' }, actor)).rejects.toMatchObject({
      code: CINEMA_ERROR_CODE.INVALID_STATUS_TRANSITION,
    });
    await expect(service.update(active.id, { status: 'closed' }, actor)).rejects.toMatchObject({
      code: CINEMA_ERROR_CODE.INVALID_STATUS_TRANSITION,
    });
    expect(rows.get(active.id)?.status).toBe('active');
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('blocks deactivating or closing a cinema with running or upcoming screenings (409 CINEMA.SCHEDULED)', async () => {
    const active = makeCinema({ status: 'active' });
    const inactive = makeCinema({ status: 'inactive' });
    const usages = new Map<string, ShowtimeUsage>([
      [active.id, { hasHistory: false, hasRunning: false, hasUpcoming: true }],
      [inactive.id, { hasHistory: false, hasRunning: false, hasUpcoming: true }],
    ]);
    const { service, audit } = setup({ initial: [active, inactive], usages });

    await expect(service.update(active.id, { status: 'inactive' }, actor)).rejects.toMatchObject({
      code: CINEMA_ERROR_CODE.SCHEDULED,
    });
    await expect(service.update(inactive.id, { status: 'closed' }, actor)).rejects.toMatchObject({
      code: CINEMA_ERROR_CODE.SCHEDULED,
    });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('blocks closing an inactive cinema when employees are still assigned (409 CINEMA.IN_USE)', async () => {
    const inactive = makeCinema({ status: 'inactive' });
    const { service, rows, audit } = setup({
      initial: [inactive],
      assignedEmployees: new Set([inactive.id]),
    });

    await expect(service.update(inactive.id, { status: 'closed' }, actor)).rejects.toMatchObject({
      code: CINEMA_ERROR_CODE.IN_USE,
      details: [expect.objectContaining({ field: 'status' })],
    });
    expect(rows.get(inactive.id)?.status).toBe('inactive');
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('allows deactivating a cinema with only past/historical screenings and records cinema.status_change', async () => {
    const active = makeCinema({ status: 'active' });
    const usages = new Map<string, ShowtimeUsage>([
      [active.id, { hasHistory: true, hasRunning: false, hasUpcoming: false }],
    ]);
    const { service, recordedAudits } = setup({ initial: [active], usages });

    const updated = await service.update(
      active.id,
      { name: 'CTS Nguyen Du Updated', status: 'inactive' },
      actor,
    );

    expect(updated.status).toBe('inactive');
    expect(updated.name).toBe('CTS Nguyen Du Updated');
    expect(recordedAudits).toEqual([
      expect.objectContaining({
        action: 'cinema.update',
        targetId: active.id,
        changes: { name: ['CTS Nguyen Du', 'CTS Nguyen Du Updated'] },
      }),
      expect.objectContaining({
        action: 'cinema.status_change',
        targetId: active.id,
        changes: { status: ['active', 'inactive'] },
      }),
    ]);
  });

  it.each<CinemaStatus>(['active', 'inactive', 'closed'])(
    'refuses to delete a %s cinema with 422 CINEMA.NOT_DRAFT',
    async (status) => {
      const cinema = makeCinema({ status });
      const { service, audit } = setup({ initial: [cinema] });

      await expect(service.delete(cinema.id, actor)).rejects.toMatchObject({
        code: CINEMA_ERROR_CODE.NOT_DRAFT,
      });
      expect(audit.record).not.toHaveBeenCalled();
    },
  );

  it('preserves unrelated foreign key errors raised by audit logging', async () => {
    const row = makeCinema({ status: 'draft' });
    const { service, audit } = setup({ initial: [row] });
    const error = pgError('23503', 'audit_logs_actor_id_fkey');
    audit.record.mockRejectedValueOnce(error);

    await expect(service.delete(row.id, actor)).rejects.toBe(error);
  });

  it.each(['rooms_cinema_id_fkey', 'users_cinema_id_fkey', 'cinema_concessions_cinema_id_fkey'])(
    'blocks deleting a draft cinema referenced by %s with 409 CINEMA.IN_USE',
    async (constraint) => {
      const draft = makeCinema({ status: 'draft' });
      const { service, audit } = setup({ initial: [draft], deleteConstraint: constraint });

      await expect(service.delete(draft.id, actor)).rejects.toMatchObject({
        code: CINEMA_ERROR_CODE.IN_USE,
      });
      expect(audit.record).not.toHaveBeenCalled();
    },
  );

  it('blocks deleting a draft cinema referenced by showtimes with 409 CINEMA.IN_USE', async () => {
    const draft = makeCinema({ status: 'draft' });
    const usages = new Map<string, ShowtimeUsage>([
      [draft.id, { hasHistory: true, hasRunning: false, hasUpcoming: false }],
    ]);
    const { service, audit } = setup({ initial: [draft], usages });

    await expect(service.delete(draft.id, actor)).rejects.toMatchObject({
      code: CINEMA_ERROR_CODE.IN_USE,
    });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('deletes an unreferenced draft cinema and records cinema.delete audit', async () => {
    const draft = makeCinema({ status: 'draft' });
    const { service, rows, recordedAudits } = setup({ initial: [draft] });

    await service.delete(draft.id, actor);

    expect(rows.has(draft.id)).toBe(false);
    expect(recordedAudits).toEqual([
      expect.objectContaining({
        action: 'cinema.delete',
        targetType: 'cinema',
        targetId: draft.id,
      }),
    ]);
  });

  it('scopes list and get to assigned cinema for staff/manager, returning 404 outside scope', async () => {
    const assigned = makeCinema({ name: 'Assigned Cinema' });
    const other = makeCinema({ name: 'Other Cinema' });
    const { service, getLastListQuery } = setup({ initial: [assigned, other] });

    const adminAuth = makeAuth('admin');
    const adminList = await service.list(
      { page: 1, limit: 20, sort: ['createdAt:desc'] },
      adminAuth,
    );
    expect(adminList.items).toHaveLength(2);
    expect(getLastListQuery()?.cinemaId).toBeUndefined();
    await expect(service.get(other.id, adminAuth)).resolves.toMatchObject({ id: other.id });

    const staffAuth = makeAuth('staff', assigned.id);
    const staffList = await service.list(
      { page: 1, limit: 20, sort: ['createdAt:desc'] },
      staffAuth,
    );
    expect(staffList.items.map((c) => c.id)).toEqual([assigned.id]);
    expect(getLastListQuery()?.cinemaId).toBe(assigned.id);

    await expect(service.get(assigned.id, staffAuth)).resolves.toMatchObject({ id: assigned.id });
    await expect(service.get(other.id, staffAuth)).rejects.toMatchObject({
      code: CINEMA_ERROR_CODE.NOT_FOUND,
    });

    const customerAuth = makeAuth('customer');
    expect(() =>
      service.list({ page: 1, limit: 20, sort: ['createdAt:desc'] }, customerAuth),
    ).toThrow(ForbiddenException);
  });
});
