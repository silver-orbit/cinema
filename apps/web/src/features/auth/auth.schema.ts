import { PASSWORD_MAX_BYTES, passwordSchema } from '@repo/contracts';
import { z } from 'zod';
import { tKey } from '@/i18n';

const utf8Encoder = new TextEncoder();
const utf8ByteLength = (value: string) => utf8Encoder.encode(value).length;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(
    z
      .email(tKey('Enter a valid email address', 'account'))
      .max(254, tKey('Email is too long', 'account')),
  );

export const loginSchema = z.object({
  email: emailSchema,
  password: z
    .string()
    .min(1, tKey('Enter your password', 'account'))
    .refine(
      (value) => utf8ByteLength(value) <= PASSWORD_MAX_BYTES,
      tKey('Password is too long', 'account'),
    ),
  remember: z.boolean(),
});

export const registerSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(1, tKey('Enter your full name', 'account'))
      .max(100, tKey('Full name is too long', 'account')),
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string().min(1, tKey('Confirm your password', 'account')),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: tKey('Passwords do not match', 'account'),
    path: ['confirmPassword'],
  });

export type LoginFormValues = z.infer<typeof loginSchema>;
export type RegisterFormValues = z.infer<typeof registerSchema>;
