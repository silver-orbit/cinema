import { describe, expect, it } from 'vitest';
import { can, isCinemaRole, PERMISSIONS, ROLE_PERMISSIONS, ROLES } from '../src';

describe('can', () => {
  it('gives admins every permission', () => {
    for (const permission of PERMISSIONS) {
      expect(can('admin', permission)).toBe(true);
    }
  });

  it('reserves the users:read permission for admins', () => {
    for (const role of ROLES.filter((r) => r !== 'admin')) {
      expect(can(role, 'users:read')).toBe(false);
    }
  });
});

describe('ROLE_PERMISSIONS', () => {
  it('lists only known permissions', () => {
    for (const permissions of Object.values(ROLE_PERMISSIONS)) {
      for (const permission of permissions) {
        expect(PERMISSIONS).toContain(permission);
      }
    }
  });
});

describe('isCinemaRole', () => {
  it('recognizes only staff and managers as cinema roles', () => {
    expect(ROLES.filter(isCinemaRole)).toEqual(['staff', 'manager']);
  });
});

describe('cinema permissions', () => {
  it('separates operational reads, showtime management and catalog administration', () => {
    for (const role of ['staff', 'manager'] as const) {
      expect(can(role, 'showtimes:read')).toBe(true);
      expect(can(role, 'rooms:manage')).toBe(false);
      expect(can(role, 'users:update-cinema')).toBe(false);
    }
    expect(can('staff', 'showtimes:manage')).toBe(false);
    expect(can('manager', 'showtimes:manage')).toBe(true);
    expect(can('customer', 'showtimes:read')).toBe(false);
  });

  it.each([
    ['tickets:check-in', ['staff', 'manager', 'admin']],
    ['counter:serve', ['staff', 'manager', 'admin']],
    ['refunds:process', ['staff', 'manager', 'admin']],
    ['orders:read', ['manager', 'admin']],
    ['reports:read', ['manager', 'admin']],
    ['payments:reconcile', ['admin']],
  ] as const)('grants %s to %j only', (permission, roles) => {
    expect(ROLES.filter((role) => can(role, permission)).sort()).toEqual([...roles].sort());
  });
});
