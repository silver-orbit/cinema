import { z } from 'zod';
import type { ActiveSession } from '@/features/account/security.api';
import { passwordSchema } from '@/features/auth/forgot-password.schema';

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: passwordSchema,
    confirmPassword: z.string().min(1, 'Please confirm your new password'),
  })
  .refine(
    (data) => data.currentPassword.length === 0 || data.newPassword !== data.currentPassword,
    {
      message: 'New password must be different from your current password',
      path: ['newPassword'],
    },
  )
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export type ChangePasswordValues = z.infer<typeof changePasswordSchema>;

export const changeEmailSchema = z.object({
  newEmail: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email('Enter a valid email address').max(254, 'Email is too long')),
});

export type ChangeEmailValues = z.infer<typeof changeEmailSchema>;

export const confirmEmailSchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit verification code'),
});

export type ConfirmEmailValues = z.infer<typeof confirmEmailSchema>;

function toTimestamp(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * Returns a new array with the current session first and the remaining sessions
 * ordered by `lastUsedAt` descending (most recent first).
 */
export function sortSessions(sessions: readonly ActiveSession[]): ActiveSession[] {
  return [...sessions].sort((a, b) => {
    if (a.current !== b.current) return a.current ? -1 : 1;
    return toTimestamp(b.lastUsedAt) - toTimestamp(a.lastUsedAt);
  });
}
