import { describe, expect, it } from 'vitest';
import { loginSchema, registerSchema } from '@/features/auth/auth.schema';

describe('loginSchema', () => {
  const base = { email: 'member@cts.vn', password: 'secret123', remember: false };

  it('rejects an empty password', () => {
    expect(loginSchema.safeParse({ ...base, password: '' }).success).toBe(false);
  });

  it('accepts a 72-byte password and rejects 73 bytes', () => {
    expect(loginSchema.safeParse({ ...base, password: 'a'.repeat(72) }).success).toBe(true);
    expect(loginSchema.safeParse({ ...base, password: 'a'.repeat(73) }).success).toBe(false);
  });

  it('counts multibyte characters by UTF-8 bytes', () => {
    // 'é' is 2 bytes: 71 ASCII + 'é' = 73 bytes.
    expect(loginSchema.safeParse({ ...base, password: `${'a'.repeat(71)}é` }).success).toBe(false);
    // '😀' is 4 bytes: 68 + 4 = 72 bytes.
    expect(loginSchema.safeParse({ ...base, password: `${'a'.repeat(68)}😀` }).success).toBe(true);
  });

  it('normalizes email whitespace and case', () => {
    const result = loginSchema.safeParse({ ...base, email: '  Member@CTS.VN ' });
    expect(result.success).toBe(true);
    expect(result.data?.email).toBe('member@cts.vn');
  });
});

describe('registerSchema', () => {
  const base = {
    fullName: 'Nguyen Van A',
    email: 'member@cts.vn',
    password: 'secret123',
    confirmPassword: 'secret123',
  };

  it('enforces the 8–72 UTF-8 byte password range', () => {
    expect(
      registerSchema.safeParse({ ...base, password: 'a'.repeat(7), confirmPassword: 'a'.repeat(7) })
        .success,
    ).toBe(false);
    expect(
      registerSchema.safeParse({ ...base, password: 'a'.repeat(8), confirmPassword: 'a'.repeat(8) })
        .success,
    ).toBe(true);
    expect(
      registerSchema.safeParse({
        ...base,
        password: 'a'.repeat(72),
        confirmPassword: 'a'.repeat(72),
      }).success,
    ).toBe(true);
    expect(
      registerSchema.safeParse({
        ...base,
        password: 'a'.repeat(73),
        confirmPassword: 'a'.repeat(73),
      }).success,
    ).toBe(false);
    // 'é' is 2 bytes: 6 + 2 = 8 bytes → ok; 7 + 2 = 9 → also ok, check boundary via 6+'é'=8.
    expect(
      registerSchema.safeParse({
        ...base,
        password: `${'a'.repeat(6)}é`,
        confirmPassword: `${'a'.repeat(6)}é`,
      }).success,
    ).toBe(true);
    // 71 ASCII + 'é' = 73 bytes.
    expect(
      registerSchema.safeParse({
        ...base,
        password: `${'a'.repeat(71)}é`,
        confirmPassword: `${'a'.repeat(71)}é`,
      }).success,
    ).toBe(false);
  });

  it('rejects mismatched passwords', () => {
    expect(registerSchema.safeParse({ ...base, confirmPassword: 'different' }).success).toBe(false);
  });

  it('trims and bounds the full name', () => {
    const trimmed = registerSchema.safeParse({ ...base, fullName: '  Nguyen Van A  ' });
    expect(trimmed.success).toBe(true);
    expect(trimmed.data?.fullName).toBe('Nguyen Van A');

    expect(registerSchema.safeParse({ ...base, fullName: '   ' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, fullName: 'a'.repeat(100) }).success).toBe(true);
    expect(registerSchema.safeParse({ ...base, fullName: 'a'.repeat(101) }).success).toBe(false);
  });
});
