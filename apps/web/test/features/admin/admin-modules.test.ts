import { describe, expect, it } from 'vitest';
import { adminModules, canEnterAdmin, visibleAdminModules } from '@/features/admin/admin-modules';

describe('visibleAdminModules', () => {
  it('admin sees all modules', () => {
    expect(visibleAdminModules('admin').map((m) => m.path)).toEqual([
      'seat-types',
      'audit-logs',
      'users',
      'movies',
      'cinemas',
      'concessions',
      'showtimes',
      'pricing',
      'orders',
      'reconciliations',
      'reports',
    ]);
  });

  it('manager sees operational modules plus orders and reports', () => {
    expect(visibleAdminModules('manager').map((m) => m.path)).toEqual([
      'seat-types',
      'movies',
      'cinemas',
      'concessions',
      'showtimes',
      'orders',
      'reports',
    ]);
  });

  it('staff sees operational modules only — orders and reports stay hidden', () => {
    expect(visibleAdminModules('staff').map((m) => m.path)).toEqual([
      'seat-types',
      'movies',
      'cinemas',
      'concessions',
      'showtimes',
    ]);
  });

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
  it('declares a read or manage permission per module', () => {
    for (const m of adminModules) {
      expect(m.permission).toMatch(/:(read|manage|reconcile)$/);
      expect(m.path).toBeTruthy();
      expect(typeof m.lazy).toBe('function');
    }
  });
});
