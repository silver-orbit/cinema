import type { Db } from '@repo/backend/database';
import type { AuditActor, AuditActors } from '@/modules/audit-logs';

type ActorRow = { id: string; email: string; full_name: string };

/** Implements the audit-logs module's `AuditActors` port over `users`. */
export class AuditActorsReader implements AuditActors {
  constructor(private readonly db: Db) {}

  async byIds(userIds: string[]): Promise<Map<string, AuditActor>> {
    if (userIds.length === 0) return new Map();
    const rows = await this.db<ActorRow>('users')
      .whereIn('id', userIds)
      .select<ActorRow[]>('id', 'email', 'full_name');
    return new Map(
      rows.map((row) => [row.id, { id: row.id, email: row.email, fullName: row.full_name }]),
    );
  }
}
