import {
  checkInTicket as apiCheckInTicket,
  verifyTicket as apiVerifyTicket,
} from '@/api/generated/endpoints/tickets/tickets';
import type { ScannedTicketDto, TicketCheckInDto, VerifyTicketDto } from '@/api/generated/model';

export type ScannedTicket = NonNullable<ScannedTicketDto>;
export type VerifyResult = VerifyTicketDto;
export type CheckInResult = TicketCheckInDto;

/** Client-side read timeout so slow or hung servers do not wedge the gate. */
export const CHECK_IN_CLIENT_TIMEOUT_MS = 8_000;

export class CheckInTimeoutError extends Error {
  constructor() {
    super('No response from server');
    this.name = 'CheckInTimeoutError';
  }
}

/** Trim, uppercase, drop spaces and dashes; codes arrive typed or camera-scanned. */
export function normalizeTicketCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '');
}

/**
 * QR payloads are opaque. Extract a `code`/`t` field from JSON or a URL;
 * anything else is treated as the code itself.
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

function withTimeout<T>(run: (signal: AbortSignal) => Promise<T>, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new CheckInTimeoutError());
    }, timeoutMs);
    run(controller.signal).then(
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
  input: { code: string; showtimeId?: string },
  opts: { timeoutMs?: number } = {},
): Promise<VerifyResult> {
  const body = input.showtimeId
    ? { code: input.code, showtimeId: input.showtimeId }
    : { code: input.code };
  return withTimeout(
    (signal) => apiVerifyTicket(body, { signal }).then((res) => res.data),
    opts.timeoutMs ?? CHECK_IN_CLIENT_TIMEOUT_MS,
  );
}

export function checkInTicket(
  input: { ticketId: string; showtimeId?: string },
  opts: { timeoutMs?: number } = {},
): Promise<CheckInResult> {
  const body = input.showtimeId ? { showtimeId: input.showtimeId } : {};
  return withTimeout(
    (signal) => apiCheckInTicket(input.ticketId, body, { signal }).then((res) => res.data),
    opts.timeoutMs ?? CHECK_IN_CLIENT_TIMEOUT_MS,
  );
}
