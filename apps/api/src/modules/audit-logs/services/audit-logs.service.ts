import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import type { AuditLog, ListAuditLogsParams, NewAuditLog } from '../model/audit-logs.model';
import type { AuditLogsRepository } from '../model/audit-logs.repository';

export type AuditActor = {
  id: string;
  email: string;
  fullName: string;
};

/** Who did the logged actions, owned by the users module. */
export interface AuditActors {
  /** Actors by user id; unknown ids are missing from the map. */
  byIds(userIds: string[]): Promise<Map<string, AuditActor>>;
}

export type AuditLogWithActor = AuditLog & { actor: AuditActor };

export class AuditLogsService {
  constructor(
    private readonly logs: AuditLogsRepository,
    private readonly actors: AuditActors,
  ) {}

  /** Takes the transaction of the action: if logging fails, the action rolls back too. */
  async record(trx: Knex.Transaction, log: NewAuditLog): Promise<void> {
    await this.logs.with(trx).create(log);
  }

  /** For an action that happens once per target but may be retried after another service did it. */
  async recordOnce(trx: Knex.Transaction, log: NewAuditLog & { targetId: string }): Promise<void> {
    await this.logs.with(trx).createOnce(log);
  }

  async recordMany(trx: Knex.Transaction, logs: NewAuditLog[]) {
    await this.logs.with(trx).createMany(logs);
  }
  async list(query: ListAuditLogsParams): Promise<Page<AuditLogWithActor>> {
    const page = await this.logs.list(query);
    // One call for the whole page.
    const actors = await this.actors.byIds([...new Set(page.items.map((log) => log.actorId))]);
    return {
      ...page,
      items: page.items.map((log) => {
        const actor = actors.get(log.actorId);
        // `actor_id` is a foreign key and users are never deleted.
        if (!actor) throw new Error(`Audit log ${log.id} has no actor`);
        return { ...log, actor };
      }),
    };
  }
}

export type BatchAuditWriter = Pick<AuditLogsService, 'recordMany'>;
export type OnceAuditWriter = Pick<AuditLogsService, 'recordOnce'>;
export type AuditWriter = Pick<AuditLogsService, 'record'>;
