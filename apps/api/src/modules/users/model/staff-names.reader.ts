import type { OrderStaff } from '@/modules/orders';
import type { TicketStaff } from '@/modules/tickets';
import type { Knex } from 'knex';

/** Names the staff who scanned tickets (Tickets port) or handed over concessions (Orders port). */
export class StaffNamesReader implements TicketStaff, OrderStaff {
  async names(trx: Knex.Transaction, userIds: readonly string[]) {
    if (!userIds.length) return new Map<string, string>();
    const rows = await trx('users')
      .whereIn('id', userIds)
      .select<{ id: string; fullName: string }[]>('id', 'full_name as fullName');
    return new Map(rows.map((row) => [row.id, row.fullName]));
  }
}
