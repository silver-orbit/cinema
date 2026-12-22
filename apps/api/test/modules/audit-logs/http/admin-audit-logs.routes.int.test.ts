import type { AuditLogPageResponse } from '@/modules/audit-logs/http/audit-logs.dto';
import { AuditLogsRepository } from '@/modules/audit-logs/model/audit-logs.repository';
import { AuditLogsService } from '@/modules/audit-logs/services/audit-logs.service';
import { AuditActorsReader } from '@/modules/users/model/audit-actors.reader';
import { useTestDb } from '@test/support/database';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, createTestApp } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

describe('audit logs with a database', () => {
  const { db } = useTestDb();
  const auditLogs = new AuditLogsService(new AuditLogsRepository(db), new AuditActorsReader(db));

  async function insertAdmin() {
    const admin = makeUserRow({ full_name: 'Admin' });
    await db('users').insert({ ...admin, role: 'admin' });
    return admin;
  }

  it('records an action and lists it with its actor', async () => {
    const admin = await insertAdmin();
    const targetId = randomUUID();
    await db.transaction(async (trx) => {
      await auditLogs.record(trx, {
        actorId: admin.id,
        action: 'user.ban',
        targetType: 'user',
        targetId,
        changes: { status: ['active', 'banned'] },
        reason: 'Spam',
        ipAddress: '127.0.0.1',
        requestId: 'req-1',
      });
      await auditLogs.record(trx, {
        actorId: admin.id,
        action: 'user.password_reset',
        targetType: 'user',
        targetId: randomUUID(),
      });
    });

    const res = await request(createTestApp({ db }))
      .get('/api/v1/admin/audit-logs')
      .query({ action: 'user.ban', targetType: 'user', targetId, actorId: admin.id })
      .set('authorization', await adminBearer(db, admin.id));

    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(1);
    expect(res.body.data).toMatchObject([
      {
        actor: { id: admin.id, email: admin.email, fullName: 'Admin' },
        action: 'user.ban',
        targetType: 'user',
        targetId,
        changes: { status: ['active', 'banned'] },
        reason: 'Spam',
        ipAddress: '127.0.0.1',
        requestId: 'req-1',
      },
    ]);
  });

  it('lists newest first, within from and to', async () => {
    const admin = await insertAdmin();
    const row = (created_at: string) => ({
      actor_id: admin.id,
      action: 'user.update',
      target_type: 'user',
      target_id: randomUUID(),
      created_at,
    });
    await db('audit_logs').insert([
      row('2026-12-01T00:00:00Z'),
      row('2026-12-02T00:00:00Z'),
      row('2026-12-03T00:00:00Z'),
    ]);

    const { items, total } = await auditLogs.list({
      page: 1,
      limit: 20,
      from: new Date('2026-12-02T00:00:00Z'),
      to: new Date('2026-12-03T00:00:00Z'),
    });

    expect(total).toBe(2);
    expect(items.map(({ createdAt }) => createdAt.toISOString())).toEqual([
      '2026-12-03T00:00:00.000Z',
      '2026-12-02T00:00:00.000Z',
    ]);
  });

  it('includes an entry when its returned createdAt is used as the end time', async () => {
    const admin = await insertAdmin();
    const targetId = randomUUID();
    const boundaryId = randomUUID();
    const row = {
      actor_id: admin.id,
      action: 'user.update',
      target_type: 'user',
      target_id: targetId,
    };
    await db('audit_logs').insert([
      { ...row, id: boundaryId, created_at: '2026-12-02T00:00:00.123456Z' },
      { ...row, created_at: '2026-12-02T00:00:00.124Z' },
    ]);

    const app = createTestApp({ db });
    const authorization = await adminBearer(db, admin.id);
    const initial = await request(app)
      .get('/api/v1/admin/audit-logs')
      .set('authorization', authorization)
      .query({ targetId })
      .expect(200);
    const { data } = initial.body as AuditLogPageResponse;
    const [, boundary] = data;
    expect(boundary).toMatchObject({ id: boundaryId, createdAt: '2026-12-02T00:00:00.123Z' });

    const filtered = await request(app)
      .get('/api/v1/admin/audit-logs')
      .set('authorization', authorization)
      .query({ targetId, to: boundary.createdAt })
      .expect(200);

    expect(filtered.body.meta.total).toBe(1);
    expect(filtered.body.data).toMatchObject([{ id: boundaryId }]);
  });

  it('rolls the action back when logging fails', async () => {
    const admin = await insertAdmin();

    await expect(
      db.transaction(async (trx) => {
        await trx('users').where({ id: admin.id }).update({ full_name: 'Changed' });
        // Unknown actor: the foreign key rejects the log.
        await auditLogs.record(trx, {
          actorId: randomUUID(),
          action: 'user.update',
          targetType: 'user',
          targetId: admin.id,
        });
      }),
    ).rejects.toThrow(/audit_logs_actor_id_fkey/);

    expect(await db('users').where({ id: admin.id }).first()).toHaveProperty('full_name', 'Admin');
  });
});

describe('catalog audit targets', () => {
  const { db } = useTestDb();
  it('records a seat type by code and prevents a second target key', async () => {
    const admin = makeUserRow();
    await db('users').insert({ ...admin, role: 'admin' });
    const auditLogs = new AuditLogsService(new AuditLogsRepository(db), new AuditActorsReader(db));
    await db.transaction((trx) =>
      auditLogs.record(trx, {
        actorId: admin.id,
        action: 'seat_type.update',
        targetType: 'seat_type',
        targetKey: 'VIP',
      }),
    );
    const page = await auditLogs.list({ page: 1, limit: 10 });
    expect(page.items).toMatchObject([
      { targetId: null, targetKey: 'VIP', action: 'seat_type.update' },
    ]);
    await expect(db('audit_logs').update({ target_id: randomUUID() })).rejects.toMatchObject({
      code: '23514',
    });
    await expect(db('audit_logs').update({ target_key: null })).rejects.toMatchObject({
      code: '23514',
    });
  });
});
