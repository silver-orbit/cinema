import { bookingLookupSchema, verifyBookingLookupSchema, type OrderStatus } from '@repo/contracts';
import { z } from 'zod';
import { ApiError } from '@/api/client';

export const LOOKUP_RESULTS_PAGE_SIZE = 20;
export const LOOKUP_OTP_COOLDOWN_SECONDS = 60;
export const LOOKUP_OTP_VALIDITY_MINUTES = 10;
export const LOOKUP_SESSION_MINUTES = 10;
export const LOOKUP_MAX_OTP_ATTEMPTS = 5;

const BOOKING_CODE_PATTERN = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Removes spaces and hyphens and uppercases a manually entered booking code. */
export function normalizeBookingCode(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase();
}

export const lookupRequestFormSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Enter your email address.')
    .transform((value) => value.toLowerCase())
    .refine(
      (value) => bookingLookupSchema.shape.email.safeParse(value).success,
      'Enter a valid email address.',
    ),
  bookingCode: z
    .string()
    .optional()
    .transform((value) => {
      if (!value) return '';
      return normalizeBookingCode(value);
    })
    .refine(
      (value) => value === '' || BOOKING_CODE_PATTERN.test(value),
      'Booking code must be 10 characters (A–Z excluding I, O and digits 2–9).',
    ),
});

export type LookupRequestFormInput = z.input<typeof lookupRequestFormSchema>;
export type LookupRequestFormValues = z.output<typeof lookupRequestFormSchema>;

export const lookupVerifyFormSchema = z.object({
  code: z
    .string()
    .refine(
      (value) => verifyBookingLookupSchema.shape.code.safeParse(value).success,
      'Enter the 6-digit verification code.',
    ),
});

export type LookupVerifyFormValues = z.infer<typeof lookupVerifyFormSchema>;

/** Builds the strict API payload matching @repo/contracts `bookingLookupSchema`. */
export function toBookingLookupPayload(values: LookupRequestFormValues) {
  const email = values.email.trim().toLowerCase();
  const normalizedCode = normalizeBookingCode(values.bookingCode ?? '');
  return bookingLookupSchema.parse(
    normalizedCode ? { email, bookingCode: normalizedCode } : { email },
  );
}

export function isValidOrderId(orderId: string | undefined): orderId is string {
  return typeof orderId === 'string' && UUID_PATTERN.test(orderId);
}

export function isLookupSessionExpiredError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

export function isLookupOrderNotFoundError(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.code === 'ORDER.NOT_FOUND');
}

export function isLookupOtpFieldError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return (
    error.status === 422 ||
    error.code === 'AUTH.OTP_INVALID' ||
    error.code === 'AUTH.OTP_ATTEMPTS_EXCEEDED' ||
    error.code.includes('OTP')
  );
}

export function isRateLimitError(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    (error.status === 429 ||
      error.code === 'TOO_MANY_REQUESTS' ||
      error.code === 'AUTH.OTP_RESEND_TOO_SOON')
  );
}

export function getLookupOtpErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.code === 'AUTH.OTP_ATTEMPTS_EXCEEDED') {
      return 'Too many incorrect attempts. Request a new verification code to continue.';
    }
    if (error.status === 422 || error.code === 'AUTH.OTP_INVALID') {
      return 'The verification code is invalid or expired. Check your email or request a new code.';
    }
  }
  return fallback;
}

export function getOrderStatusBadge(status: OrderStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'paid':
      return {
        label: 'Paid',
        className: 'border-success/35 bg-success/15 text-success',
      };
    case 'pending_payment':
      return {
        label: 'Awaiting payment',
        className: 'border-warning/35 bg-warning/15 text-warning',
      };
    case 'pending':
      return {
        label: 'Pending',
        className: 'border-white/15 bg-surface-2 text-soft-foreground',
      };
    case 'expired':
      return {
        label: 'Expired',
        className: 'border-white/15 bg-surface-2 text-muted-foreground',
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        className: 'border-error/35 bg-destructive/15 text-error',
      };
  }
}
