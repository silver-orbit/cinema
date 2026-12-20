import type { Db } from '@repo/backend/database';
import type { AccessScopes, UserScope } from '@/modules/auth';

export class AccessScopesReader implements AccessScopes {
  constructor(private readonly db: Db) {}

  async byIds(ids: readonly string[]): Promise<Map<string, UserScope>> {
    if (!ids.length) return new Map();
    const rows = await this.db('users')
      .whereIn('id', ids)
      .where('status', 'active')
      .select<(UserScope & { id: string })[]>('id', 'role', 'cinema_id as cinemaId');
    return new Map(rows.map(({ id, ...scope }) => [id, scope]));
  }
}
