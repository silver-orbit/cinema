import {
  fixtureCheckIn,
  fixtureVerify,
  type CheckInResult,
  type TicketSummary,
  type VerifyResult,
} from './check-in.fixture';

export type { CheckInResult, TicketSummary, VerifyResult };

/** Client-side read timeout — slow or hung servers must not wedge the gate. */
export const CHECK_IN_CLIENT_TIMEOUT_MS = 8_000;

export class CheckInTimeoutError extends Error {
  constructor() {
    super('No response from server');
    this.name = 'CheckInTimeoutError';
  }
}

/** Trim, uppercase, drop spaces and dashes — codes arrive typed or camera-scanned. */
export function normalizeTicketCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '');
}

/**
 * QR payloads are opaque per #222. Extract a `code`/`t` field from JSON or a
 * URL; anything else is treated as the code itself.
 */
export function parseScannedPayload(text: string): string {
  const raw = text.trim();
  if (raw.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        const field = obj.code ?? obj.t;
        if (typeof field === 'string' && field.trim()) return normalizeTicketCode(field);
      }
    } catch {
      // Fall through to treating the whole payload as the code.
    }
  }
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      const field = url.searchParams.get('code') ?? url.searchParams.get('t');
      if (field?.trim()) return normalizeTicketCode(field);
      const last = url.pathname.split('/').filter(Boolean).at(-1);
      if (last?.trim()) return normalizeTicketCode(last);
    } catch {
      // Fall through.
    }
  }
  return normalizeTicketCode(raw);
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new CheckInTimeoutError()), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function verifyTicket(
  input: { code: string; cinemaId: string; showtimeId?: string },
  opts: { timeoutMs?: number } = {},
): Promise<VerifyResult> {
  return withTimeout(fixtureVerify(input), opts.timeoutMs ?? CHECK_IN_CLIENT_TIMEOUT_MS);
}

export function checkInTicket(
  input: { ticketId: string; idempotencyKey: string },
  opts: { timeoutMs?: number } = {},
): Promise<CheckInResult> {
  // The fixture ignores the key; the real API must make check-in idempotent on it.
  return withTimeout(fixtureCheckIn(input), opts.timeoutMs ?? CHECK_IN_CLIENT_TIMEOUT_MS);
}
