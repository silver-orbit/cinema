import { z } from 'zod';
import type { Me, UpdateMeRequest } from '@/api/generated/model';

/** `0` or `+84`, then 9 digits (matches apps/api/src/modules/users/http/me.dto.ts). */
const VIETNAMESE_PHONE = /^(0|\+84)\d{9}$/;
export const MIN_DATE_OF_BIRTH = '1900-01-01';

/** Today as `YYYY-MM-DD` in Vietnam time, matching backend validation. */
export function todayInVietnam(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now);
}

function isValidCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function createProfileSchema(today = todayInVietnam()) {
  return z.object({
    fullName: z
      .string()
      .trim()
      .min(1, 'Full name is required')
      .max(100, 'Full name must be at most 100 characters'),
    phone: z
      .string()
      .trim()
      .refine(
        (value) => value === '' || VIETNAMESE_PHONE.test(value),
        'Phone must start with 0 or +84 followed by 9 digits',
      ),
    dateOfBirth: z
      .string()
      .trim()
      .refine(
        (value) => value === '' || /^\d{4}-\d{2}-\d{2}$/.test(value),
        'Date of birth must use YYYY-MM-DD format',
      )
      .refine((value) => value === '' || isValidCalendarDate(value), 'Enter a valid date')
      .refine(
        (value) => value === '' || value >= MIN_DATE_OF_BIRTH,
        `Date of birth must not be before ${MIN_DATE_OF_BIRTH}`,
      )
      .refine((value) => value === '' || value <= today, 'Date of birth cannot be in the future'),
  });
}

export type ProfileFormValues = {
  fullName: string;
  phone: string;
  dateOfBirth: string;
};

export function toProfileFormValues(
  me: Pick<Me, 'fullName' | 'phone' | 'dateOfBirth'>,
): ProfileFormValues {
  return {
    fullName: me.fullName,
    phone: me.phone ?? '',
    dateOfBirth: me.dateOfBirth ?? '',
  };
}

/**
 * Returns only fields whose normalized value changed compared to `initial`.
 * Clearing `phone` or `dateOfBirth` sends `null` so the API removes the stored value.
 */
export function diffProfileValues(
  initial: ProfileFormValues,
  current: ProfileFormValues,
): UpdateMeRequest {
  const patch: UpdateMeRequest = {};

  const initialFullName = initial.fullName.trim();
  const nextFullName = current.fullName.trim();
  if (nextFullName !== initialFullName) {
    patch.fullName = nextFullName;
  }

  const initialPhone = initial.phone.trim() || null;
  const nextPhone = current.phone.trim() || null;
  if (nextPhone !== initialPhone) {
    patch.phone = nextPhone;
  }

  const initialDob = initial.dateOfBirth.trim() || null;
  const nextDob = current.dateOfBirth.trim() || null;
  if (nextDob !== initialDob) {
    patch.dateOfBirth = nextDob;
  }

  return patch;
}

export function hasProfileChanges(initial: ProfileFormValues, current: ProfileFormValues): boolean {
  return Object.keys(diffProfileValues(initial, current)).length > 0;
}
