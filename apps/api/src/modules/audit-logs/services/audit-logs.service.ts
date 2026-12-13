import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import type { AuditLog, ListAuditLogsParams, NewAuditLog } from '../model/audit-logs.model';
import type { AuditLogsRepository } from '../model/audit-logs.repository';
import type { AuditActor, AuditActors } from './audit-actors';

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
