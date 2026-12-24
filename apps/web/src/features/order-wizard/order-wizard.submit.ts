import { createOrderSchema, type CreateOrder } from '@repo/contracts';
import type { ErrorCode } from '@/api/generated/model';
import { ApiError } from '@/api/client';
import type { SeatDraft } from '@/features/seat-selection/seat-selection.draft';

export type ConcessionSelection = { concessionId: string; quantity: number };

/** Validates and normalises a create-order payload (sorted seatIds/concessions). */
export function buildCreatePayload(input: {
  showtimeId: string;
  seatIds: string[];
  concessions: ConcessionSelection[];
  contact: { name: string; email: string };
}): CreateOrder {
  return createOrderSchema.parse({
    showtimeId: input.showtimeId,
    seatIds: [...input.seatIds].sort(),
    concessions: [...input.concessions]
      .map((c) => ({ concessionId: c.concessionId, quantity: c.quantity }))
      .sort((a, b) => a.concessionId.localeCompare(b.concessionId)),
    contact: input.contact,
  });
}

/** Stable fingerprint of a parsed payload — identical selections hash equal. */
export function payloadHash(payload: CreateOrder): string {
  return JSON.stringify({
    showtimeId: payload.showtimeId,
    seatIds: [...payload.seatIds].sort(),
    concessions: [...payload.concessions]
      .map((c) => ({ concessionId: c.concessionId, quantity: c.quantity }))
      .sort((a, b) => a.concessionId.localeCompare(b.concessionId)),
    contact: payload.contact,
  });
}

/**
 * Reuses the stored idempotency key when the payload is unchanged (safe retry
 * of a lost response); returns a fresh key otherwise.
 */
export function resolveIdempotencyKey(
  stored: SeatDraft['idempotency'] | undefined,
  hash: string,
): { key: string; reused: boolean } {
  if (stored && stored.payloadHash === hash) return { key: stored.key, reused: true };
  return { key: crypto.randomUUID(), reused: false };
}

/** `resourceId`s carried by an ApiError, optionally filtered by field name. */
export function errorResourceIds(error: unknown, field?: string): string[] {
  if (!(error instanceof ApiError)) return [];
  return error.errors
    .filter((d) => d.resourceId && (field === undefined || d.field === field))
    .map((d) => d.resourceId as string);
}

export function isOrderError(error: unknown, code: ErrorCode): boolean {
  return error instanceof ApiError && error.code === code;
}
