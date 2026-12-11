import { z } from 'zod';
import { passwordSchema } from '@/features/auth/forgot-password.schema';

const utf8Encoder = new TextEncoder();
const utf8ByteLength = (value: string) => utf8Encoder.encode(value).length;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address').max(254, 'Email is too long'));

export const loginSchema = z.object({
  email: emailSchema,
  password: z
    .string()
    .min(1, 'Enter your password')
    .refine((value) => utf8ByteLength(value) <= 72, 'Password must be at most 72 bytes'),
  remember: z.boolean(),
});

export const registerSchema = z.object({
  fullName: z.string().trim().min(1, 'Enter your full name').max(100, 'Full name is too long'),
  email: emailSchema,
  password: passwordSchema,
});

export type LoginFormValues = z.infer<typeof loginSchema>;
export type RegisterFormValues = z.infer<typeof registerSchema>;
