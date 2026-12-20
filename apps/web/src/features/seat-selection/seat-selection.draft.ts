import { z } from 'zod';
import { MAX_ORDER_SEATS } from '@repo/contracts';

const draftSchema = z.object({
  showtimeId: z.uuid(),
  seatIds: z.array(z.uuid()).min(1).max(MAX_ORDER_SEATS),
  orderId: z.uuid().optional(),
  version: z.number().int().nonnegative().optional(),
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

export function writeSeatDraft(draft: SeatDraft): void {
  try {
    sessionStorage.setItem(key(draft.showtimeId), JSON.stringify(draft));
  } catch {
    // storage unavailable (private mode/quota) — draft is best-effort
  }
}
