import type { Knex } from 'knex';
import type { AuditLog, NewAuditLog } from '@/modules/audit-logs/model/audit-logs.model';
import type { AuditLogsRepository } from '@/modules/audit-logs/model/audit-logs.repository';

type Created = { trx: Knex.Transaction | undefined; log: NewAuditLog };

/** Remembers each created log with the transaction it was written in. */
export function createFakeAuditLogsRepository(items: AuditLog[] = []) {
  const created: Created[] = [];
  const bind = (trx?: Knex.Transaction) =>
    ({
      with: (next: Knex.Transaction) => bind(next),
      create: async (log: NewAuditLog) => void created.push({ trx, log }),
      list: async ({ page, limit }: { page: number; limit: number }) => ({
        items,
        page,
        limit,
        total: items.length,
      }),
    }) as unknown as AuditLogsRepository;
  return { created, repository: bind() };
}
