import { describe, expect, it } from 'vitest';
import { adminModules, canEnterAdmin, visibleAdminModules } from '@/features/admin/admin-modules';

describe('visibleAdminModules', () => {
  it.each(['admin', 'manager', 'staff'] as const)(
    '%s sees the seat types and concessions modules',
    (role) => {
      expect(visibleAdminModules(role).map((m) => m.path)).toEqual(['seat-types', 'concessions']);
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
