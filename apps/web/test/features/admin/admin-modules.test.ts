import { describe, expect, it } from 'vitest';
import { adminModules, canEnterAdmin, visibleAdminModules } from '@/features/admin/admin-modules';

describe('visibleAdminModules', () => {
  it('admin sees seat types, audit logs, users and movies', () => {
    expect(visibleAdminModules('admin').map((m) => m.path)).toEqual([
      'seat-types',
      'audit-logs',
      'users',
      'movies',
    ]);
  });

  it.each(['manager', 'staff'] as const)(
    '%s sees seat types and movies, not audit logs or users',
    (role) => {
      expect(visibleAdminModules(role).map((m) => m.path)).toEqual(['seat-types', 'movies']);
    },
  );

  it('customer sees nothing', () => {
    expect(visibleAdminModules('customer')).toEqual([]);
  });
});

describe('canEnterAdmin', () => {
  it.each(['admin', 'manager', 'staff'] as const)('%s can enter /admin', (role) => {
    expect(canEnterAdmin(role)).toBe(true);
  });

  it('customer cannot enter /admin', () => {
    expect(canEnterAdmin('customer')).toBe(false);
  });
});

describe('adminModules', () => {
  it('declares a read permission per module', () => {
    for (const m of adminModules) {
      expect(m.permission).toMatch(/:read$/);
      expect(m.path).toBeTruthy();
      expect(typeof m.lazy).toBe('function');
    }
  });
});
