import { describe, expect, it } from 'vitest';
import { resolveAccess } from '@/common/http/route-access';

describe('resolveAccess', () => {
  it.each(['public', 'optional', 'authenticated'] as const)('resolves the %s mode', (mode) => {
    expect(resolveAccess(mode)).toEqual({ mode });
  });

  it('requires authentication for a permission', () => {
    expect(resolveAccess('users:read')).toEqual({
      mode: 'authenticated',
      permission: 'users:read',
    });
  });
});
