import { describe, expect, it } from 'vitest';
import { can, isCinemaRole, PERMISSIONS, ROLE_PERMISSIONS, ROLES } from '../src';

describe('can', () => {
  it('gives admins every permission', () => {
    for (const permission of PERMISSIONS) {
      expect(can('admin', permission)).toBe(true);
    }
  });

  it('lets every role read and update its own profile', () => {
    for (const role of ROLES) {
      expect(can(role, 'profile:read')).toBe(true);
      expect(can(role, 'profile:update')).toBe(true);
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
