import type { TicketStaff } from '@/modules/tickets';
import type { Knex } from 'knex';

/** Implements the Tickets port that names the staff who scanned tickets. */
export class TicketStaffReader implements TicketStaff {
  async names(trx: Knex.Transaction, userIds: readonly string[]) {
    if (!userIds.length) return new Map<string, string>();
    const rows = await trx('users')
      .whereIn('id', userIds)
      .select<{ id: string; fullName: string }[]>('id', 'full_name as fullName');
    return new Map(rows.map((row) => [row.id, row.fullName]));
  }
}
