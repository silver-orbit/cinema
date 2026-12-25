import { z } from 'zod';
import { MAX_ORDER_SEATS } from '@repo/contracts';

const draftSchema = z.object({
  showtimeId: z.uuid(),
  seatIds: z.array(z.uuid()).max(MAX_ORDER_SEATS),
  orderId: z.uuid().optional(),
  version: z.number().int().nonnegative().optional(),
  concessions: z
    .array(z.strictObject({ concessionId: z.uuid(), quantity: z.number().int().positive() }))
    .optional(),
  contact: z.strictObject({ name: z.string(), email: z.string() }).optional(),
  idempotency: z.strictObject({ key: z.uuid(), payloadHash: z.string() }).optional(),
  savedAt: z.number(),
});

export type SeatDraft = z.infer<typeof draftSchema>;

const key = (showtimeId: string) => `booking-draft:${showtimeId}`;

export function readSeatDraft(showtimeId: string): SeatDraft | null {
  try {
    const raw = sessionStorage.getItem(key(showtimeId));
    if (!raw) return null;
    const parsed = draftSchema.safeParse(JSON.parse(raw));
    if (!parsed.success || parsed.data.showtimeId !== showtimeId) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

/** Draft fields that can be patched; pass null to remove a field. */
export type SeatDraftPatch = {
  seatIds?: string[];
  orderId?: string | null;
  version?: number | null;
  concessions?: SeatDraft['concessions'] | null;
  contact?: SeatDraft['contact'] | null;
  idempotency?: SeatDraft['idempotency'] | null;
};

/**
 * Merges a patch into the stored draft (or starts a new one). When `seatIds`
 * are provided and differ from the stored ones, the stored idempotency key is
 * dropped so a changed selection never reuses an old key.
 */
export function updateSeatDraft(showtimeId: string, patch: SeatDraftPatch): void {
  try {
    const current = readSeatDraft(showtimeId);
    const next: SeatDraft = current ?? { showtimeId, seatIds: [], savedAt: 0 };
    const merged = { ...next };
    // Flow switch: a patch that sets a different orderId (or clears it for a
    // fresh non-edit flow) must not inherit the previous flow's state.
    if (
      'orderId' in patch &&
      current !== null &&
      (patch.orderId ?? undefined) !== current.orderId
    ) {
      if (!('concessions' in patch)) delete merged.concessions;
      if (!('contact' in patch)) delete merged.contact;
      if (!('idempotency' in patch)) delete merged.idempotency;
      if (!('version' in patch)) delete merged.version;
    }
    for (const [field, value] of Object.entries(patch)) {
      if (value === null) {
        delete merged[field as keyof SeatDraft];
      } else {
        (merged as Record<string, unknown>)[field] = value;
      }
    }
    if (
      patch.seatIds &&
      current &&
      (patch.seatIds.length !== current.seatIds.length ||
        patch.seatIds.some((sid) => !current.seatIds.includes(sid)))
    ) {
      delete merged.idempotency;
    }
    merged.showtimeId = showtimeId;
    merged.savedAt = Date.now();
    sessionStorage.setItem(key(showtimeId), JSON.stringify(merged));
  } catch {
    // storage unavailable (private mode/quota); the draft is best-effort
  }
}

export function clearSeatDraft(showtimeId: string): void {
  try {
    sessionStorage.removeItem(key(showtimeId));
  } catch {
    // best-effort
  }
}
