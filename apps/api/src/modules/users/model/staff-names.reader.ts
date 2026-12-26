import type { OrderStaff } from '@/modules/orders';
import type { ReconciliationStaff } from '@/modules/reconciliations';
import type { RefundStaff } from '@/modules/refunds';
import type { TicketStaff } from '@/modules/tickets';
import type { Knex } from 'knex';

/** Names staff for Tickets, Orders, Refunds and Reconciliations. */
export class StaffNamesReader
  implements TicketStaff, OrderStaff, RefundStaff, ReconciliationStaff
{
  async names(trx: Knex.Transaction, userIds: readonly string[]) {
    if (!userIds.length) return new Map<string, string>();
    const rows = await trx('users')
      .whereIn('id', userIds)
      .select<{ id: string; fullName: string }[]>('id', 'full_name as fullName');
    return new Map(rows.map((row) => [row.id, row.fullName]));
  }
}
