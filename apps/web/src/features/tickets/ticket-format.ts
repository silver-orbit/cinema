import type { TicketStatus } from '@repo/contracts';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { i18n } from '@/i18n';
import { randomUuid } from '@/lib/uuid';

/** Formats a 16-character ticket code into readable 4-character groups without mutating the payload. */
export function formatTicketCode(code: string): string {
  return code.replace(/(.{4})(?=.)/g, '$1 ');
}

/** Generates a lowercase RFC 4122 UUID v4 suitable for `Idempotency-Key` headers. */
export function generateIdempotencyKey(): string {
  return randomUuid();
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
        label: i18n.t('Valid', { ns: 'account' }),
        badgeClass: 'border-success/35 bg-success/15 text-success',
        unavailableTitle: i18n.t('QR code unavailable', { ns: 'account' }),
        unavailableDescription: i18n.t(
          'This ticket does not have a scannable QR code available right now.',
          { ns: 'account' },
        ),
      };
    case 'checked_in':
      return {
        label: i18n.t('Checked in', { ns: 'account' }),
        badgeClass: 'border-white/15 bg-surface-2 text-muted-foreground',
        unavailableTitle: i18n.t('Ticket already used', { ns: 'account' }),
        unavailableDescription: i18n.t(
          'This ticket has already been checked in at the cinema, so its entry QR code is no longer active.',
          { ns: 'account' },
        ),
      };
    case 'cancelled':
      return {
        label: i18n.t('Cancelled', { ns: 'account' }),
        badgeClass: 'border-error/35 bg-destructive/15 text-error',
        unavailableTitle: i18n.t('Ticket cancelled', { ns: 'account' }),
        unavailableDescription: i18n.t(
          'This ticket has been cancelled and can no longer be scanned for entry.',
          { ns: 'account' },
        ),
      };
  }
}

export function getTicketResendErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) {
      return i18n.t(
        'Your session no longer has permission to resend tickets. Please verify or sign in again.',
        { ns: 'account' },
      );
    }
    if (error.status === 404 || error.code === 'ORDER.NOT_FOUND') {
      return i18n.t('This booking could not be found or is no longer accessible in this session.', {
        ns: 'account',
      });
    }
    if (error.status === 408 || error.status === 504 || error.code === 'TIMEOUT') {
      return i18n.t(
        'The resend request timed out. Retry to confirm without sending duplicate emails.',
        { ns: 'account' },
      );
    }
    if (error.status === 409 || error.status === 422) {
      return i18n.t('Tickets cannot be resent for this booking right now.', { ns: 'account' });
    }
  }
  return getErrorMessage(error);
}
