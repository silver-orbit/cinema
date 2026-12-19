import { describe, expect, it } from 'vitest';
import {
  assignUserCinemaSchema,
  BAN_REASON_MAX_LENGTH,
  banUserSchema,
  buildChangeUserRoleRequest,
  buildCreateUserRequest,
  createAdminUserProfileSchema,
  createChangeUserRoleSchema,
  createEmployeeSchema,
  diffAdminUserUpdate,
  EMPLOYEE_ROLES,
  resetUserPasswordSchema,
  toBanUserRequest,
  toChangeUserCinemaRequest,
  userToProfileFormValues,
} from '@/features/users/user-actions.schema';

const CINEMA_ID = '44444444-4444-4444-8444-444444444444';

describe('createAdminUserProfileSchema', () => {
  const schema = createAdminUserProfileSchema('2026-12-18');

  it('trims fullName, normalizes email to lowercase, and accepts valid optional phone/dateOfBirth', () => {
    const result = schema.safeParse({
      fullName: '  Linh Nguyen  ',
      email: '  Linh.Manager@Cinema.Local  ',
      phone: ' +84901234567 ',
      dateOfBirth: '1995-08-20',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        fullName: 'Linh Nguyen',
        email: 'linh.manager@cinema.local',
        phone: '+84901234567',
        dateOfBirth: '1995-08-20',
      });
    }
  });

  it('allows blank phone and dateOfBirth so admins can clear them', () => {
    const result = schema.safeParse({
      fullName: 'Linh Nguyen',
      email: 'linh@cinema.local',
      phone: '',
      dateOfBirth: '',
    });
    expect(result.success).toBe(true);
  });

  it('rejects empty name, invalid email, invalid Vietnamese phone, and out-of-range dates', () => {
    const result = schema.safeParse({
      fullName: '   ',
      email: 'not-an-email',
      phone: '12345',
      dateOfBirth: '2026-12-19',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const fields = new Set(result.error.issues.map((issue) => issue.path[0]));
      expect(fields).toEqual(new Set(['fullName', 'email', 'phone', 'dateOfBirth']));
    }

    expect(
      schema.safeParse({
        fullName: 'Linh',
        email: 'linh@cinema.local',
        phone: '',
        dateOfBirth: '1899-12-31',
      }).success,
    ).toBe(false);
  });
});

describe('diffAdminUserUpdate', () => {
  const user = {
    fullName: 'Linh Nguyen',
    email: 'linh@cinema.local',
    phone: '0901234567',
    dateOfBirth: '1995-08-20',
  };

  it('returns an empty patch when normalized values match', () => {
    const initial = userToProfileFormValues(user);
    expect(
      diffAdminUserUpdate(user, {
        ...initial,
        fullName: '  Linh Nguyen ',
        email: 'LINH@CINEMA.LOCAL',
      }),
    ).toEqual({});
  });

  it('sends only changed fields and uses null when clearing phone or dateOfBirth', () => {
    expect(
      diffAdminUserUpdate(user, {
        fullName: 'Linh Tran',
        email: 'linh@cinema.local',
        phone: '   ',
        dateOfBirth: '',
      }),
    ).toEqual({
      fullName: 'Linh Tran',
      phone: null,
      dateOfBirth: null,
    });
  });
});

describe('createChangeUserRoleSchema & buildChangeUserRoleRequest', () => {
  it('requires a cinema UUID when entering staff/manager without an existing cinema', () => {
    const schema = createChangeUserRoleSchema(false);

    expect(schema.safeParse({ role: 'staff', cinemaId: '' }).success).toBe(false);
    expect(schema.safeParse({ role: 'manager', cinemaId: 'not-a-uuid' }).success).toBe(false);
    expect(schema.safeParse({ role: 'staff', cinemaId: CINEMA_ID }).success).toBe(true);
    expect(schema.safeParse({ role: 'admin', cinemaId: '' }).success).toBe(true);
    expect(schema.safeParse({ role: 'customer', cinemaId: '' }).success).toBe(true);

    expect(
      buildChangeUserRoleRequest({ cinemaId: null }, { role: 'staff', cinemaId: CINEMA_ID }),
    ).toEqual({
      role: 'staff',
      cinemaId: CINEMA_ID,
    });
  });

  it('omits cinemaId when switching between staff and manager with an existing cinema', () => {
    const schema = createChangeUserRoleSchema(true);
    expect(schema.safeParse({ role: 'manager', cinemaId: '' }).success).toBe(true);

    expect(
      buildChangeUserRoleRequest({ cinemaId: CINEMA_ID }, { role: 'manager', cinemaId: '' }),
    ).toEqual({ role: 'manager' });
  });

  it('always omits cinemaId when changing to admin or customer', () => {
    expect(
      buildChangeUserRoleRequest({ cinemaId: null }, { role: 'admin', cinemaId: CINEMA_ID }),
    ).toEqual({ role: 'admin' });
    expect(
      buildChangeUserRoleRequest(
        { cinemaId: CINEMA_ID },
        { role: 'customer', cinemaId: CINEMA_ID },
      ),
    ).toEqual({ role: 'customer' });
  });
});

describe('banUserSchema & toBanUserRequest', () => {
  it('returns an empty object when reason is blank and trims non-empty reasons', () => {
    expect(toBanUserRequest({ reason: '   ' })).toEqual({});
    expect(toBanUserRequest({ reason: '  Policy violation  ' })).toEqual({
      reason: 'Policy violation',
    });
  });

  it('enforces max 500 characters and rejects NUL bytes', () => {
    expect(banUserSchema.safeParse({ reason: 'a'.repeat(BAN_REASON_MAX_LENGTH) }).success).toBe(
      true,
    );
    expect(banUserSchema.safeParse({ reason: 'a'.repeat(BAN_REASON_MAX_LENGTH + 1) }).success).toBe(
      false,
    );
    expect(banUserSchema.safeParse({ reason: 'bad\0reason' }).success).toBe(false);
  });
});

describe('resetUserPasswordSchema', () => {
  it('accepts a valid password with matching confirmation', () => {
    expect(
      resetUserPasswordSchema.safeParse({
        newPassword: 'newPassword123',
        confirmPassword: 'newPassword123',
      }).success,
    ).toBe(true);
  });

  it('rejects passwords outside 8-72 UTF-8 bytes or mismatched confirmations', () => {
    expect(
      resetUserPasswordSchema.safeParse({
        newPassword: 'short',
        confirmPassword: 'short',
      }).success,
    ).toBe(false);

    // 25 3-byte UTF-8 characters = 75 bytes > 72-byte bcrypt limit
    const overByteLimit = 'ệ'.repeat(25);
    expect(
      resetUserPasswordSchema.safeParse({
        newPassword: overByteLimit,
        confirmPassword: overByteLimit,
      }).success,
    ).toBe(false);

    const mismatch = resetUserPasswordSchema.safeParse({
      newPassword: 'validPassword123',
      confirmPassword: 'differentPassword123',
    });
    expect(mismatch.success).toBe(false);
    if (!mismatch.success) {
      expect(mismatch.error.issues[0]?.path).toEqual(['confirmPassword']);
    }
  });
});

describe('createEmployeeSchema & buildCreateUserRequest', () => {
  it('only permits employee roles and never permits customer', () => {
    expect(EMPLOYEE_ROLES).toEqual(['staff', 'manager', 'admin']);
    expect(
      createEmployeeSchema.safeParse({
        fullName: 'Customer Blocked',
        email: 'cust@cinema.local',
        role: 'customer',
        cinemaId: '',
        password: 'Password123',
        confirmPassword: 'Password123',
      }).success,
    ).toBe(false);
  });

  it('requires a cinema UUID for staff and manager and includes cinemaId in payload', () => {
    const missingCinema = createEmployeeSchema.safeParse({
      fullName: 'Minh Staff',
      email: 'Minh@Cinema.Local',
      role: 'staff',
      cinemaId: '',
      password: 'Password123',
      confirmPassword: 'Password123',
    });
    expect(missingCinema.success).toBe(false);
    if (!missingCinema.success) {
      expect(missingCinema.error.issues[0]?.path).toEqual(['cinemaId']);
    }

    const valid = createEmployeeSchema.parse({
      fullName: '  Minh Manager  ',
      email: '  Minh@Cinema.Local ',
      role: 'manager',
      cinemaId: CINEMA_ID,
      password: 'Password123',
      confirmPassword: 'Password123',
    });
    expect(buildCreateUserRequest(valid)).toEqual({
      fullName: 'Minh Manager',
      email: 'minh@cinema.local',
      role: 'manager',
      cinemaId: CINEMA_ID,
      password: 'Password123',
    });
  });

  it('rejects a cinemaId for admin and omits cinemaId in payload', () => {
    expect(
      createEmployeeSchema.safeParse({
        fullName: 'Root Admin',
        email: 'root@cinema.local',
        role: 'admin',
        cinemaId: CINEMA_ID,
        password: 'Password123',
        confirmPassword: 'Password123',
      }).success,
    ).toBe(false);

    const validAdmin = createEmployeeSchema.parse({
      fullName: 'Root Admin',
      email: 'ROOT@CINEMA.LOCAL',
      role: 'admin',
      cinemaId: '',
      password: 'Password123',
      confirmPassword: 'Password123',
    });
    expect(buildCreateUserRequest(validAdmin)).toEqual({
      fullName: 'Root Admin',
      email: 'root@cinema.local',
      role: 'admin',
      password: 'Password123',
    });
  });
});

describe('assignUserCinemaSchema & toChangeUserCinemaRequest', () => {
  it('requires a valid cinema UUID', () => {
    expect(assignUserCinemaSchema.safeParse({ cinemaId: '' }).success).toBe(false);
    expect(assignUserCinemaSchema.safeParse({ cinemaId: 'invalid' }).success).toBe(false);
    const parsed = assignUserCinemaSchema.parse({ cinemaId: CINEMA_ID });
    expect(toChangeUserCinemaRequest(parsed)).toEqual({ cinemaId: CINEMA_ID });
  });
});
