import { describe, expect, it } from 'vitest';
import {
  isValidOrderId,
  lookupRequestFormSchema,
  lookupVerifyFormSchema,
  normalizeBookingCode,
  toBookingLookupPayload,
} from '@/features/booking-lookup/booking-lookup.schema';

describe('booking-lookup.schema', () => {
  it('normalizes booking codes by stripping whitespace/hyphens and uppercasing', () => {
    expect(normalizeBookingCode(' 7kdm3-rxn8t ')).toBe('7KDM3RXN8T');
    expect(normalizeBookingCode('7kdm3 rxn8t')).toBe('7KDM3RXN8T');
  });

  it('accepts a valid email without a booking code and omits bookingCode in API payload', () => {
    const parsed = lookupRequestFormSchema.parse({
      email: '  Guest.User@Example.COM  ',
      bookingCode: '   ',
    });
    expect(parsed).toEqual({ email: 'guest.user@example.com', bookingCode: '' });
    expect(toBookingLookupPayload(parsed)).toEqual({ email: 'guest.user@example.com' });
  });

  it('accepts a valid email with an optional 10-char booking code', () => {
    const parsed = lookupRequestFormSchema.parse({
      email: 'guest@example.com',
      bookingCode: '7kdm3-rxn8t',
    });
    expect(toBookingLookupPayload(parsed)).toEqual({
      email: 'guest@example.com',
      bookingCode: '7KDM3RXN8T',
    });
  });

  it('rejects invalid emails and invalid booking codes (wrong length or ambiguous characters)', () => {
    expect(
      lookupRequestFormSchema.safeParse({ email: 'not-an-email', bookingCode: '' }).success,
    ).toBe(false);
    expect(
      lookupRequestFormSchema.safeParse({ email: 'guest@example.com', bookingCode: 'SHORT' })
        .success,
    ).toBe(false);
    // Excluded alphabet characters: 0, 1, I, O
    expect(
      lookupRequestFormSchema.safeParse({ email: 'guest@example.com', bookingCode: '7KDM3RXN8O' })
        .success,
    ).toBe(false);
    expect(
      lookupRequestFormSchema.safeParse({ email: 'guest@example.com', bookingCode: '7KDM3RXN81' })
        .success,
    ).toBe(false);
  });

  it('validates 6-digit OTP codes strictly', () => {
    expect(lookupVerifyFormSchema.safeParse({ code: '123456' }).success).toBe(true);
    expect(lookupVerifyFormSchema.safeParse({ code: '12345' }).success).toBe(false);
    expect(lookupVerifyFormSchema.safeParse({ code: '12345a' }).success).toBe(false);
  });

  it('validates order UUIDs', () => {
    expect(isValidOrderId('e9a25399-ca49-4b36-aebd-74aebcb21181')).toBe(true);
    expect(isValidOrderId('not-a-uuid')).toBe(false);
    expect(isValidOrderId(undefined)).toBe(false);
  });
});
