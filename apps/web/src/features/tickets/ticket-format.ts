import type { TicketStatus } from '@repo/contracts';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';

/** Formats a 16-character ticket code into readable 4-character groups without mutating the payload. */
export function formatTicketCode(code: string): string {
  return code.replace(/(.{4})(?=.)/g, '$1 ');
}

/** Generates a lowercase RFC 4122 UUID v4 suitable for `Idempotency-Key` headers. */
export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().toLowerCase();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function getTicketStatusMeta(status: TicketStatus): {
  label: string;
  badgeClass: string;
  unavailableTitle: string;
  unavailableDescription: string;
} {
  switch (status) {
    case 'issued':
      return {
        label: 'Valid',
        badgeClass: 'border-success/35 bg-success/15 text-success',
        unavailableTitle: 'QR code unavailable',
        unavailableDescription:
          'This ticket does not have a scannable QR code available right now.',
      };
    case 'checked_in':
      return {
        label: 'Checked in',
        badgeClass: 'border-white/15 bg-surface-2 text-muted-foreground',
        unavailableTitle: 'Ticket already used',
        unavailableDescription:
          'This ticket has already been checked in at the cinema, so its entry QR code is no longer active.',
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        badgeClass: 'border-error/35 bg-destructive/15 text-error',
        unavailableTitle: 'Ticket cancelled',
        unavailableDescription:
          'This ticket has been cancelled and can no longer be scanned for entry.',
      };
  }
}

export function getTicketResendErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) {
      return 'Your session no longer has permission to resend tickets. Please verify or sign in again.';
    }
    if (error.status === 404 || error.code === 'ORDER.NOT_FOUND') {
      return 'This booking could not be found or is no longer accessible in this session.';
    }
    if (error.status === 408 || error.status === 504 || error.code === 'TIMEOUT') {
      return 'The resend request timed out. Retry to confirm without sending duplicate emails.';
    }
    if (error.status === 409 || error.status === 422) {
      return 'Tickets cannot be resent for this booking right now.';
    }
  }
  return getErrorMessage(error);
}
