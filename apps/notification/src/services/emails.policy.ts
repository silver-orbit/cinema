import {
  bookingLookupOtpEmailSchema,
  refundAccountNeededEmailSchema,
  refundCompletedEmailSchema,
  refundRequestedEmailSchema,
  type BookingLookupOtpEmail,
  type BookingTicketEmail,
  type OtpEmailData,
  type OtpEmailTemplate,
  type RefundAccountNeededEmail,
  type RefundCompletedEmail,
  type RefundRequestedEmail,
} from '@repo/backend';
import type { OutboxMessage } from '../model/emails.model';

const MINUTE_MS = 60 * 1000;

/** Retry delays in minutes after the 1st through 4th failed send attempts. */
export const RETRY_BACKOFF_MINUTES = [1, 5, 15, 60] as const;

/** Initial delivery attempt plus one attempt per backoff step. */
export const MAX_SEND_ATTEMPTS = RETRY_BACKOFF_MINUTES.length + 1;

/** Short lease applied while an SMTP send is in flight so concurrent workers skip the row. */
export const SEND_LEASE_MS = 60 * 1000;

/** Maximum due rows claimed per retry job tick. */
export const RETRY_BATCH_SIZE = 20;

/** Default interval between outbox retry ticks. */
export const RETRY_INTERVAL_MS = 30 * 1000;

/** Recorded as `last_error` / `email_logs.error` when an OTP expires before delivery succeeds. */
export const EXPIRED_EMAIL_REASON = 'expired';

export type FailureOutcome =
  | { status: 'pending'; attempts: number; availableAt: Date }
  | { status: 'failed'; attempts: number };

export function nextSendLease(now: Date): Date {
  return new Date(now.getTime() + SEND_LEASE_MS);
}

/** True once `createdAt + expiresInMinutes` has elapsed. */
export function isEmailExpired(createdAt: Date, expiresInMinutes: number, now: Date): boolean {
  return now.getTime() >= createdAt.getTime() + expiresInMinutes * MINUTE_MS;
}

/**
 * Computes the next outbox state after a send attempt fails.
 * `previousAttempts` is the counter stored before the failed send (`0` on the initial send).
 */
export function planFailureOutcome(previousAttempts: number, now: Date): FailureOutcome {
  const attempts = Math.max(1, previousAttempts + 1);
  if (previousAttempts < 0 || attempts >= MAX_SEND_ATTEMPTS) {
    return { status: 'failed', attempts };
  }

  const delayMinutes = RETRY_BACKOFF_MINUTES[previousAttempts];
  if (delayMinutes === undefined) {
    return { status: 'failed', attempts };
  }

  return {
    status: 'pending',
    attempts,
    availableAt: new Date(now.getTime() + delayMinutes * MINUTE_MS),
  };
}

export type PreparedDelivery =
  | { kind: 'ready'; template: 'booking-lookup-otp'; data: BookingLookupOtpEmail }
  | { kind: 'ready'; template: 'booking-ticket'; data: BookingTicketEmail }
  | { kind: 'ready'; template: 'refund-requested'; data: RefundRequestedEmail }
  | { kind: 'ready'; template: 'refund-completed'; data: RefundCompletedEmail }
  | { kind: 'ready'; template: 'refund-account-needed'; data: RefundAccountNeededEmail }
  | { kind: 'ready'; template: OtpEmailTemplate; data: OtpEmailData }
  | { kind: 'expired' }
  | { kind: 'invalid' };

// Persisted messages predate the stricter HTTP validation. Preserve their original values.
export function prepareDelivery(message: OutboxMessage, now: Date): PreparedDelivery {
  if (message.type === 'booking-ticket') {
    return prepareBookingTicketDelivery(message.payload);
  }
  if (message.type === 'refund-requested') {
    const parsed = refundRequestedEmailSchema.safeParse(message.payload);
    return parsed.success
      ? { kind: 'ready', template: message.type, data: parsed.data }
      : { kind: 'invalid' };
  }
  if (message.type === 'refund-completed') {
    const parsed = refundCompletedEmailSchema.safeParse(message.payload);
    return parsed.success
      ? { kind: 'ready', template: message.type, data: parsed.data }
      : { kind: 'invalid' };
  }
  if (message.type === 'refund-account-needed') {
    const parsed = refundAccountNeededEmailSchema.safeParse(message.payload);
    return parsed.success
      ? { kind: 'ready', template: message.type, data: parsed.data }
      : { kind: 'invalid' };
  }
  if (message.type === 'booking-lookup-otp') {
    const parsed = bookingLookupOtpEmailSchema.safeParse(message.payload);
    if (!parsed.success) return { kind: 'invalid' };
    if (isEmailExpired(message.createdAt, parsed.data.expiresInMinutes, now))
      return { kind: 'expired' };
    return { kind: 'ready', template: message.type, data: parsed.data };
  }
  return prepareOtpDelivery(message.type, message, now);
}

function prepareOtpDelivery(
  template: OtpEmailTemplate,
  message: OutboxMessage,
  now: Date,
): PreparedDelivery {
  const { fullName, code, expiresInMinutes } = message.payload ?? {};
  if (
    typeof fullName !== 'string' ||
    typeof code !== 'string' ||
    typeof expiresInMinutes !== 'number'
  )
    return { kind: 'invalid' };
  if (isEmailExpired(message.createdAt, expiresInMinutes, now)) return { kind: 'expired' };
  return {
    kind: 'ready',
    template,
    data: { fullName, code, expiresInMinutes },
  };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function prepareBookingTicketDelivery(
  payload: Record<string, unknown> | null | undefined,
): PreparedDelivery {
  const { bookingCode, screening, tickets } = payload ?? {};
  if (!isNonEmptyString(bookingCode)) return { kind: 'invalid' };
  if (!screening || typeof screening !== 'object') return { kind: 'invalid' };

  const { movieTitle, cinemaName, roomName, startsAt } = screening as Record<string, unknown>;
  if (
    !isNonEmptyString(movieTitle) ||
    !isNonEmptyString(cinemaName) ||
    !isNonEmptyString(roomName) ||
    !isNonEmptyString(startsAt)
  ) {
    return { kind: 'invalid' };
  }

  if (!Array.isArray(tickets) || tickets.length === 0) return { kind: 'invalid' };
  const parsedTickets: BookingTicketEmail['tickets'] = [];
  for (const rawItem of tickets) {
    if (!rawItem || typeof rawItem !== 'object') return { kind: 'invalid' };
    const { seatLabel, ticketCode, qrPayload } = rawItem as Record<string, unknown>;
    if (!isNonEmptyString(seatLabel) || !isNonEmptyString(ticketCode)) return { kind: 'invalid' };
    if (qrPayload !== undefined && typeof qrPayload !== 'string') return { kind: 'invalid' };
    parsedTickets.push({
      seatLabel,
      ticketCode,
      ...(qrPayload !== undefined ? { qrPayload } : {}),
    });
  }

  return {
    kind: 'ready',
    template: 'booking-ticket',
    data: {
      bookingCode,
      screening: { movieTitle, cinemaName, roomName, startsAt },
      tickets: parsedTickets,
    },
  };
}
