import { describe, expect, it } from 'vitest';
import { forgotPasswordSchema, resetPasswordSchema } from '@/features/auth/forgot-password.schema';

describe('resetPasswordSchema newPassword', () => {
  it('enforces 8 to 72 UTF-8 bytes, including multi-byte characters', () => {
    const passwordSchema = resetPasswordSchema.shape.newPassword;
    expect(passwordSchema.safeParse('1234567').success).toBe(false);
    expect(passwordSchema.safeParse('12345678').success).toBe(true);
    expect(passwordSchema.safeParse('a'.repeat(72)).success).toBe(true);
    expect(passwordSchema.safeParse('a'.repeat(73)).success).toBe(false);
    // Each "ệ" is 3 bytes in UTF-8: 24 * 3 = 72 bytes (valid), 25 * 3 = 75 bytes (invalid).
    expect(passwordSchema.safeParse('ệ'.repeat(24)).success).toBe(true);
    expect(passwordSchema.safeParse('ệ'.repeat(25)).success).toBe(false);
  });
});

describe('forgotPasswordSchema', () => {
  it('trims and lowercases valid emails and rejects invalid ones', () => {
    expect(forgotPasswordSchema.parse({ email: '  User@Example.COM ' })).toEqual({
      email: 'user@example.com',
    });
    expect(forgotPasswordSchema.safeParse({ email: 'not-an-email' }).success).toBe(false);
  });
});

describe('resetPasswordSchema', () => {
  it('rejects a short password', () => {
    const result = resetPasswordSchema.safeParse({
      code: '123456',
      newPassword: 'short',
      confirmPassword: 'short',
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['newPassword']);
  });

  it('rejects mismatched passwords', () => {
    const result = resetPasswordSchema.safeParse({
      code: '123456',
      newPassword: 'password123',
      confirmPassword: 'password456',
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({
      path: ['confirmPassword'],
      message: 'Passwords do not match',
    });
  });

  it('rejects codes with fewer than 6 digits', () => {
    const result = resetPasswordSchema.safeParse({
      code: '12345',
      newPassword: 'password123',
      confirmPassword: 'password123',
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['code']);
  });

  it('accepts a 6-digit code and matching valid password', () => {
    const result = resetPasswordSchema.safeParse({
      code: '123456',
      newPassword: 'new-secure-password',
      confirmPassword: 'new-secure-password',
    });

    expect(result.success).toBe(true);
  });
});
