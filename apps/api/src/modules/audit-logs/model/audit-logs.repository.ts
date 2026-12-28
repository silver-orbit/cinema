import { toOffset } from '@/common/requests';
import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import type { AuditLog, ListAuditLogsParams, NewAuditLog } from './audit-logs.model';

type AuditLogRow = {
  id: string;
  actor_id: string;
  action: AuditLog['action'];
  target_type: AuditLog['targetType'];
  target_id: string | null;
  target_key: string | null;
  cinema_id: string | null;
  changes: AuditLog['changes'];
  reason: string | null;
  ip_address: string | null;
  request_id: string | null;
  created_at: Date;
};

type TargetId = { targetId: string };

/** Append-only: no update or delete. */
export class AuditLogsRepository<T extends Db = Db> {
  constructor(private readonly db: T) {}

  with(trx: Knex.Transaction): AuditLogsRepository<Knex.Transaction> {
    return new AuditLogsRepository(trx);
  }

  private logs() {
    return this.db<AuditLogRow>('audit_logs');
  }

  async create(this: AuditLogsRepository<Knex.Transaction>, log: NewAuditLog): Promise<void> {
    return this.createMany([log]);
  }
  async createMany(this: AuditLogsRepository<Knex.Transaction>, logs: NewAuditLog[]) {
    await this.logs().insert(
      logs.map((log) => ({
        actor_id: log.actorId,
        action: log.action,
        target_type: log.targetType,
        target_id: log.targetId ?? null,
        target_key: log.targetKey ?? null,
        cinema_id: log.cinemaId ?? null,
        changes: log.changes ?? null,
        reason: log.reason ?? null,
        ip_address: log.ipAddress ?? null,
        request_id: log.requestId ?? null,
      })),
    );
  }

  /** False when this target already has the action. Concurrent callers wait for each other. */
  async createOnce(this: AuditLogsRepository<Knex.Transaction>, log: NewAuditLog & TargetId) {
    const { action, targetType, targetId } = log;
    await this.db.raw(
      "SELECT pg_advisory_xact_lock(hashtext(current_schema() || ':audit:' || ?::text),hashtext(?::text))",
      [action, targetId],
    );
    const where = { action, target_type: targetType, target_id: targetId };
    if (await this.logs().where(where).first('id')) return false;
    await this.create(log);
    return true;
  }

  /** Newest first. */
  async list(query: ListAuditLogsParams): Promise<Page<AuditLog>> {
    const filtered = this.logs();
    if (query.actorId) filtered.where('actor_id', query.actorId);
    if (query.action) filtered.where('action', query.action);
    if (query.targetType) filtered.where('target_type', query.targetType);
    if (query.targetId) filtered.where('target_id', query.targetId);
    if (query.from) filtered.where('created_at', '>=', query.from);
    if (query.to) {
      // Include the full millisecond represented by `to`.
      const nextMillisecond = new Date(query.to.getTime() + 1);
      filtered.where('created_at', '<', nextMillisecond);
    }
    const { limit, offset } = toOffset(query);

    const [rows, total] = await Promise.all([
      filtered
        .clone()
        .select<AuditLogRow[]>('*')
        // `id` last keeps paging stable.
        .orderBy([
          { column: 'created_at', order: 'desc' },
          { column: 'id', order: 'asc' },
        ])
        .limit(limit)
        .offset(offset),
      filtered.clone().count<{ count: string }>({ count: '*' }).first(),
    ]);

    return {
      items: rows.map(toAuditLog),
      page: query.page,
      limit: query.limit,
      total: Number(total?.count ?? 0),
    };
  }
}

function toAuditLog(row: AuditLogRow): AuditLog {
  return {
    id: row.id,
    actorId: row.actor_id,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    targetKey: row.target_key,
    cinemaId: row.cinema_id,
    changes: row.changes,
    reason: row.reason,
    ipAddress: row.ip_address,
    requestId: row.request_id,
    createdAt: row.created_at,
  };
}
