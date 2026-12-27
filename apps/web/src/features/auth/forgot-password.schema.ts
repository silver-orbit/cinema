import { passwordSchema } from '@repo/contracts';
import { z } from 'zod';
import { tKey } from '@/i18n';

export const forgotPasswordSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email(tKey('Enter a valid email address')).max(254, tKey('Email is too long'))),
});

export type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    code: z.string().regex(/^\d{6}$/, tKey('Enter the 6-digit verification code')),
    newPassword: passwordSchema,
    confirmPassword: z.string().min(1, tKey('Please confirm your new password')),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: tKey('Passwords do not match'),
    path: ['confirmPassword'],
  });

export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;
