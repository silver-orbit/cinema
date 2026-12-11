import { z } from 'zod';

const utf8Encoder = new TextEncoder();
const utf8ByteLength = (value: string) => utf8Encoder.encode(value).length;

/**
 * 8–72 UTF-8 bytes (bcrypt limit).
 * TODO(#45): import `passwordSchema` from `@repo/contracts` once #45 merges.
 */
export const passwordSchema = z
  .string()
  .refine((value) => utf8ByteLength(value) >= 8, 'Password must be at least 8 characters')
  .refine((value) => utf8ByteLength(value) <= 72, 'Password must be at most 72 bytes');

export const forgotPasswordSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email('Enter a valid email address').max(254, 'Email is too long')),
});

export type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit verification code'),
    newPassword: passwordSchema,
    confirmPassword: z.string().min(1, 'Please confirm your new password'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;
