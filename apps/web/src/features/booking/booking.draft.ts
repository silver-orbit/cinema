import { z } from 'zod';
import { MAX_ORDER_SEATS } from '@repo/contracts';
import { EMPTY_BOOKING, type BookingState } from './booking.state';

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

type BookingDraft = z.infer<typeof draftSchema>;

const storageKey = (showtimeId: string) => `booking-draft:${showtimeId}`;

/** Restores the tab's draft; a missing or corrupt one gives an empty booking. */
export function readBookingDraft(showtimeId: string): BookingState {
  try {
    const raw = sessionStorage.getItem(storageKey(showtimeId));
    if (!raw) return EMPTY_BOOKING;
    const parsed = draftSchema.safeParse(JSON.parse(raw));
    if (!parsed.success || parsed.data.showtimeId !== showtimeId) return EMPTY_BOOKING;
    const { orderId, version, seatIds, concessions, contact, idempotency } = parsed.data;
    return {
      orderId,
      version,
      // The stored shape has no "untouched" marker for seats, so empty means untouched.
      seatIds: seatIds.length > 0 ? seatIds : null,
      concessions: concessions ?? null,
      contact: contact ?? null,
      idempotency: idempotency ?? null,
    };
  } catch {
    return EMPTY_BOOKING;
  }
}

export function writeBookingDraft(showtimeId: string, state: BookingState): void {
  const draft: BookingDraft = {
    showtimeId,
    seatIds: state.seatIds ?? [],
    orderId: state.orderId,
    version: state.version,
    concessions: state.concessions ?? undefined,
    contact: state.contact ?? undefined,
    idempotency: state.idempotency ?? undefined,
    savedAt: Date.now(),
  };
  try {
    sessionStorage.setItem(storageKey(showtimeId), JSON.stringify(draft));
  } catch {
    // Storage can be unavailable (private mode, quota); the draft is best-effort.
  }
}

export function clearBookingDraft(showtimeId: string): void {
  try {
    sessionStorage.removeItem(storageKey(showtimeId));
  } catch {
    // Best-effort.
  }
}
