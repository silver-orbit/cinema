import * as refunds from '@/db/migrations/20261224000000_create_refunds';
import * as checkIn from '@/db/migrations/20261224000100_replace_ticket_collection_with_check_in';
import * as orderCinema from '@/db/migrations/20261224000200_add_order_cinema';
import * as orderTiers from '@/db/migrations/20261224000300_add_order_cancellation_tiers';
import * as auditActions from '@/db/migrations/20261224000400_add_refund_audit_actions';
import * as accountAudit from '@/db/migrations/20261224000500_add_refund_account_audit_action';
import type { Db } from '@repo/backend/database';

const migrations = [refunds, checkIn, orderCinema, orderTiers, auditActions, accountAudit];

/** Tests of older migrations undo these first, because they build on the same tables. */
export async function undoRefundMigrations(db: Db) {
  for (const { down } of [...migrations].reverse()) await db.transaction(down);
}

export async function redoRefundMigrations(db: Db) {
  for (const { up } of migrations) await db.transaction(up);
}
