import { passwordSchema } from '@repo/contracts';
import { z } from 'zod';
import type { Session } from '@/api/generated/model';
import { tKey } from '@/i18n';

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, tKey('Enter your current password', 'account')),
    newPassword: passwordSchema,
    confirmPassword: z.string().min(1, tKey('Please confirm your new password', 'account')),
  })
  .refine(
    (data) => data.currentPassword.length === 0 || data.newPassword !== data.currentPassword,
    {
      message: tKey('New password must be different from your current password', 'account'),
      path: ['newPassword'],
    },
  )
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: tKey('Passwords do not match', 'account'),
    path: ['confirmPassword'],
  });

export type ChangePasswordValues = z.infer<typeof changePasswordSchema>;

export const changeEmailSchema = z.object({
  newEmail: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(
      z
        .email(tKey('Enter a valid email address', 'account'))
        .max(254, tKey('Email is too long', 'account')),
    ),
});

export type ChangeEmailValues = z.infer<typeof changeEmailSchema>;

export const confirmEmailSchema = z.object({
  code: z.string().regex(/^\d{6}$/, tKey('Enter the 6-digit verification code', 'account')),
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
export function sortSessions(sessions: readonly Session[]): Session[] {
  return [...sessions].sort((a, b) => {
    if (a.current !== b.current) return a.current ? -1 : 1;
    return toTimestamp(b.lastUsedAt) - toTimestamp(a.lastUsedAt);
  });
}
