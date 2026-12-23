import { randomInt } from 'node:crypto';

/** No 0, 1, I or O, so a code read aloud or typed from paper is not ambiguous. */
export const TICKET_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const TICKET_CODE_LENGTH = 16;

const TICKET_CODE = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{16}$/;
const BOOKING_CODE = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 16 characters from a 32-letter alphabet: 80 random bits, from a CSPRNG. */
export function generateTicketCode(): string {
  return Array.from(
    { length: TICKET_CODE_LENGTH },
    () => TICKET_CODE_ALPHABET[randomInt(TICKET_CODE_ALPHABET.length)],
  ).join('');
}

/** What a scanner or a typed field produced, once normalized. */
export type ScannedInput =
  | { kind: 'ticket'; code: string }
  | { kind: 'booking'; code: string }
  | { kind: 'order'; id: string }
  | { kind: 'invalid' };

/**
 * Normalizes a typed or scanned value: spaces and hyphens are dropped and letters upper-cased,
 * so "abcd-efgh 2345 6789" and the QR text read the same. Booking codes and order IDs are told
 * apart so the caller can say "this is not a ticket" instead of "ticket not found".
 */
export function parseScannedInput(raw: string): ScannedInput {
  const trimmed = raw.trim();
  if (UUID.test(trimmed)) return { kind: 'order', id: trimmed.toLowerCase() };
  const compact = trimmed.replace(/[\s-]+/g, '').toUpperCase();
  if (TICKET_CODE.test(compact)) return { kind: 'ticket', code: compact };
  if (BOOKING_CODE.test(compact)) return { kind: 'booking', code: compact };
  return { kind: 'invalid' };
}

/** The QR carries the ticket code itself: no personal data, payment data or internal IDs. */
export function toQrPayload(code: string): string {
  if (!TICKET_CODE.test(code)) throw new Error('Not a ticket code');
  return code;
}

/** Groups of four for the fallback text under the QR, e.g. "ABCD-EFGH-2345-6789". */
export function formatTicketCode(code: string): string {
  return code.match(/.{1,4}/g)?.join('-') ?? code;
}
