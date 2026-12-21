import { Client } from 'pg';
import type { TestInfo } from '@playwright/test';

/**
 * Test-only DB fixture helpers: shift server-side times past what the HTTP API
 * allows (sales close and bill deadlines have minimum windows). Queries run with
 * the E2E_DATABASE_URL role — api.orders/api.showtimes UPDATE, payment.payments
 * SELECT only.
 */
export function requireDb(testInfo: TestInfo): void {
  if (process.env.E2E_DATABASE_URL) return;
  const reason = 'E2E_DATABASE_URL is required for DB-shifted deadline fixtures';
  if (process.env.CI) throw new Error(reason);
  testInfo.skip(true, reason);
}

async function withDb<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: process.env.E2E_DATABASE_URL });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** Cap sales close to soon after now so a new bill's deadlines are capped by it. */
export async function closeSalesSoon(showtimeId: string): Promise<string> {
  const { rows } = await withDb((c) =>
    c.query<{ sales_close_at: Date }>(
      `UPDATE api.showtimes SET sales_close_at = now() + interval '3 minutes'
       WHERE id = $1 RETURNING sales_close_at`,
      [showtimeId],
    ),
  );
  if (!rows[0]) throw new Error(`Showtime ${showtimeId} not found`);
  return rows[0].sales_close_at.toISOString();
}

interface ShiftedOrder {
  paymentExpiresAt: string;
  expiresAt: string;
}

async function shiftOrder(orderId: string, anchorColumn: string, gap: string) {
  const { rows } = await withDb((c) =>
    c.query<{ payment_expires_at: Date; expires_at: Date }>(
      `UPDATE api.orders o
       SET created_at = o.created_at - s.d,
           confirmed_at = o.confirmed_at - s.d,
           payment_expires_at = o.payment_expires_at - s.d,
           expires_at = o.expires_at - s.d
       FROM (SELECT ${anchorColumn} - now() + interval '${gap}' AS d
             FROM api.orders WHERE id = $1) s
       WHERE o.id = $1 RETURNING o.payment_expires_at, o.expires_at`,
      [orderId],
    ),
  );
  if (!rows[0]) throw new Error(`Order ${orderId} not found`);
  return {
    paymentExpiresAt: rows[0].payment_expires_at.toISOString(),
    expiresAt: rows[0].expires_at.toISOString(),
  } satisfies ShiftedOrder;
}

/** Move a confirmed order's clock so paymentExpiresAt passed a few seconds ago. */
export function enterReconciliationMinute(orderId: string) {
  return shiftOrder(orderId, 'payment_expires_at', '5 seconds');
}

/** Move a confirmed order's clock so expiresAt just passed. */
export function passExpiresAt(orderId: string) {
  return shiftOrder(orderId, 'expires_at', '1 second');
}

// Teardown only: shift active holds for this run after all browser assertions have finished.
export async function expireTrackedHolds(orderIds: string[], showtimeIds: string[]) {
  if (!process.env.E2E_DATABASE_URL || !orderIds.length) return;
  await withDb((c) =>
    c.query(
      `
    UPDATE api.orders SET created_at=created_at-interval '12 minutes',
      confirmed_at=confirmed_at-interval '12 minutes',
      payment_expires_at=payment_expires_at-interval '12 minutes',
      expires_at=expires_at-interval '12 minutes'
    WHERE id=ANY($1::uuid[]) AND showtime_id=ANY($2::uuid[])
      AND status IN ('pending','pending_payment') AND expires_at>clock_timestamp()
  `,
      [orderIds, showtimeIds],
    ),
  );
}

export async function countPayments(orderId: string): Promise<number> {
  const { rows } = await withDb((c) =>
    c.query<{ n: number }>('SELECT count(*)::int AS n FROM payment.payments WHERE order_id = $1', [
      orderId,
    ]),
  );
  return rows[0]!.n;
}
