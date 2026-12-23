import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { listAuditLogsQuerySchema } from '@/modules/audit-logs/http/audit-logs.dto';
import { bearer, createTestApp } from '@test/support/helpers';

describe('listAuditLogsQuerySchema', () => {
  const early = '2026-12-01T00:00:00Z';
  const late = '2026-12-02T00:00:00+07:00';

  it('reads from and to as dates', () => {
    expect(listAuditLogsQuerySchema.parse({ from: early, to: late })).toEqual({
      page: 1,
      limit: 20,
      from: new Date(early),
      to: new Date(late),
    });
  });

  it('rejects from after to, and accepts equal times', () => {
    expect(listAuditLogsQuerySchema.safeParse({ from: late, to: early }).success).toBe(false);
    expect(listAuditLogsQuerySchema.safeParse({ from: early, to: early }).success).toBe(true);
  });

  it('rejects unknown actions, target types, ids and times without an offset', () => {
    for (const query of [
      { action: 'user.delete' },
      { targetType: 'unknown' },
      { actorId: 'abc' },
      { targetId: 'abc' },
      { from: '2026-12-01T00:00:00' },
    ]) {
      expect(listAuditLogsQuerySchema.safeParse(query).success).toBe(false);
    }
  });
});

describe('GET /api/v1/admin/audit-logs', () => {
  const app = createTestApp();

  it('is for admins only', async () => {
    const path = '/api/v1/admin/audit-logs';
    expect((await request(app).get(path)).status).toBe(401);
    for (const role of ['customer', 'staff', 'manager'] as const) {
      const res = await request(app)
        .get(path)
        .set('authorization', await bearer(role));
      expect(res.status).toBe(403);
    }
  });
});
