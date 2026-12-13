import { describe, expect, it } from 'vitest';
import { PASSWORD_MAX_BYTES, PASSWORD_MIN_BYTES, passwordSchema } from '../src';

describe('passwordSchema', () => {
  it('exposes the 8–72 UTF-8 byte bounds', () => {
    expect(PASSWORD_MIN_BYTES).toBe(8);
    expect(PASSWORD_MAX_BYTES).toBe(72);
  });

  it.each([
    // 8 ASCII bytes
    '12345678',
    // 72 ASCII bytes
    'a'.repeat(72),
    // 6 chars, 8 UTF-8 bytes ('ậ' is 3 bytes)
    'mật123',
    // 24 chars, 72 UTF-8 bytes
    'ậ'.repeat(24),
    // 2 emojis (4 UTF-16 code units), 8 UTF-8 bytes
    '🎉🎉',
  ])('accepts valid 8–72 UTF-8 byte password %j', (value) => {
    expect(passwordSchema.safeParse(value).success).toBe(true);
  });

  it.each([
    '',
    // 7 ASCII bytes
    '1234567',
    // 73 ASCII bytes
    'a'.repeat(73),
    // 5 chars, 7 UTF-8 bytes
    'mật12',
    // 25 chars, 73 UTF-8 bytes
    `${'ậ'.repeat(24)}a`,
  ])('rejects out-of-range UTF-8 byte password %j', (value) => {
    expect(passwordSchema.safeParse(value).success).toBe(false);
  });
});
