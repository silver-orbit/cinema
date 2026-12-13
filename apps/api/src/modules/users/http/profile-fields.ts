import { z } from '@/openapi/zod';

/** `0` or `+84`, then 9 digits. */
const VIETNAMESE_PHONE = /^(0|\+84)\d{9}$/;
const MIN_DATE_OF_BIRTH = '1900-01-01';

/** Today as a `YYYY-MM-DD` date in Vietnam, where users enter their birthday. */
export function todayInVietnam(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now);
}

/** Profile fields of a PATCH body, the same rules for `/me` and for admins. */
export const profileFields = {
  fullName: z.string().trim().min(1).max(100).optional(),
  phone: z
    .string()
    .trim()
    .regex(VIETNAMESE_PHONE, 'Must be 0 or +84 followed by 9 digits')
    .nullable()
    .optional()
    .openapi({ description: 'Send `null` to clear.', example: '0901234567' }),
  dateOfBirth: z.iso
    .date()
    .refine((date) => date >= MIN_DATE_OF_BIRTH, `Must not be before ${MIN_DATE_OF_BIRTH}`)
    .refine((date) => date <= todayInVietnam(), 'Must not be in the future')
    .nullable()
    .optional()
    .openapi({ description: '`YYYY-MM-DD`. Send `null` to clear.', example: '2000-02-29' }),
};

/** Unknown fields are stripped before this runs, so a body of only those is empty. */
export function hasValue(body: Record<string, unknown>): boolean {
  return Object.values(body).some((value) => value !== undefined);
}
