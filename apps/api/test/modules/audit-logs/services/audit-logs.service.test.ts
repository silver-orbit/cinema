import { randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { describe, expect, it } from 'vitest';
import type { AuditActor, AuditActors } from '@/modules/audit-logs';
import type { AuditLog } from '@/modules/audit-logs/model/audit-logs.model';
import { AuditLogsService } from '@/modules/audit-logs/services/audit-logs.service';
import { createFakeAuditLogsRepository } from '@test/support/fakes/audit-logs.repository';

const actor: AuditActor = { id: randomUUID(), email: 'admin@example.com', fullName: 'Admin' };

function fakeActors() {
  const calls: string[][] = [];
  const actors: AuditActors = {
    async byIds(ids) {
      calls.push(ids);
      return new Map([[actor.id, actor]]);
    },
  };
  return { actors, calls };
}

function makeLog(): AuditLog {
  return {
    id: randomUUID(),
    actorId: actor.id,
    action: 'user.ban',
    targetType: 'user',
    targetId: randomUUID(),
    targetKey: null,
    cinemaId: null,
    changes: { status: ['active', 'banned'] },
    reason: null,
    ipAddress: null,
    requestId: null,
    createdAt: new Date('2026-12-13T00:00:00.000Z'),
  };
}

describe('AuditLogsService', () => {
  it('records the whole entry in the transaction of the caller', async () => {
    const { created, repository } = createFakeAuditLogsRepository();
    const trx = {} as Knex.Transaction;
    const entry = {
      actorId: actor.id,
      action: 'user.ban',
      targetType: 'user',
      targetId: randomUUID(),
      reason: 'Spam bookings',
      ipAddress: '127.0.0.1',
      requestId: 'req-1',
    } as const;

    await new AuditLogsService(repository, fakeActors().actors).record(trx, entry);

    expect(created).toHaveLength(1);
    expect(created[0]?.trx).toBe(trx);
    expect(created[0]?.log).toEqual(entry);
  });

  it('adds the actor to each log, asking once per distinct actor', async () => {
    const logs = [makeLog(), makeLog()];
    const { actors, calls } = fakeActors();
    const service = new AuditLogsService(createFakeAuditLogsRepository(logs).repository, actors);

    const page = await service.list({ page: 1, limit: 20 });

    expect(page.items).toEqual(logs.map((log) => ({ ...log, actor })));
    expect(calls).toEqual([[actor.id]]);
  });
});
