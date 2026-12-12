import { describe, expect, it } from 'vitest';
import type { ActiveSession } from '@/features/account/security.api';
import { changePasswordSchema, sortSessions } from '@/features/account/security.schema';

describe('changePasswordSchema', () => {
  it('accepts valid distinct current and new passwords with matching confirmation', () => {
    const result = changePasswordSchema.safeParse({
      currentPassword: 'OldPassword123!',
      newPassword: 'NewPassword456!',
      confirmPassword: 'NewPassword456!',
    });

    expect(result.success).toBe(true);
  });

  it('rejects when new password equals current password', () => {
    const result = changePasswordSchema.safeParse({
      currentPassword: 'SamePassword123!',
      newPassword: 'SamePassword123!',
      confirmPassword: 'SamePassword123!',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ['newPassword'],
            message: 'New password must be different from your current password',
          }),
        ]),
      );
    }
  });

  it('rejects when confirm password does not match new password', () => {
    const result = changePasswordSchema.safeParse({
      currentPassword: 'OldPassword123!',
      newPassword: 'NewPassword456!',
      confirmPassword: 'DifferentPassword789!',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ['confirmPassword'],
            message: 'Passwords do not match',
          }),
        ]),
      );
    }
  });

  it('rejects new passwords outside the 8-72 UTF-8 byte limit', () => {
    const tooShort = changePasswordSchema.safeParse({
      currentPassword: 'OldPassword123!',
      newPassword: 'short',
      confirmPassword: 'short',
    });
    expect(tooShort.success).toBe(false);

    // 25 Vietnamese 3-byte chars = 75 UTF-8 bytes (> 72).
    const over72Bytes = 'ế'.repeat(25);
    const tooLong = changePasswordSchema.safeParse({
      currentPassword: 'OldPassword123!',
      newPassword: over72Bytes,
      confirmPassword: over72Bytes,
    });
    expect(tooLong.success).toBe(false);
  });
});

describe('sortSessions', () => {
  const makeSession = (id: string, lastUsedAt: string, current = false): ActiveSession => ({
    id,
    device: `Device ${id}`,
    ipAddress: '127.0.0.1',
    createdAt: '2026-01-01T00:00:00Z',
    lastUsedAt,
    current,
  });

  it('places the current session first and sorts remaining sessions by lastUsedAt descending', () => {
    const input: ActiveSession[] = [
      makeSession('oldest', '2026-06-01T08:00:00Z', false),
      makeSession('newest-other', '2026-06-03T12:00:00Z', false),
      makeSession('current', '2026-06-02T10:00:00Z', true),
      makeSession('middle-other', '2026-06-02T15:00:00Z', false),
    ];

    const sorted = sortSessions(input);

    expect(sorted.map((s) => s.id)).toEqual(['current', 'newest-other', 'middle-other', 'oldest']);
    // Must not mutate the original array.
    expect(input.map((s) => s.id)).toEqual(['oldest', 'newest-other', 'current', 'middle-other']);
  });
});
