import type { NewAuditLog } from '@/modules/audit-logs';
import type { User } from '@/modules/users';
import type { UsersRepository } from '@/modules/users/model/users.repository';
import { UserAdminService } from '@/modules/users/services/user-admin.service';
import type { Db } from '@repo/backend/database';
import { makeUser } from '@test/support/factories/users';
import { createFakeSignInMethods } from '@test/support/fakes/sign-in-methods';
import { transactionRepo } from '@test/support/fakes/transaction';
import { createFakeUsersRepository } from '@test/support/fakes/users.repository';
import type { Knex } from 'knex';
import { describe, expect, it } from 'vitest';

const trx = {} as Knex.Transaction;
const fakeDb = {
  transaction: <T>(fn: (trx: Knex.Transaction) => Promise<T>) => fn(trx),
} as unknown as Db;
const unknownId = '00000000-0000-4000-8000-000000000099';

function setup(extra: User[] = []) {
  const admin = makeUser({ role: 'admin' });
  const customer = makeUser({ email: 'an@example.com', fullName: 'An', emailVerifiedAt: null });
  const users = createFakeUsersRepository([admin, customer, ...extra]);
  const revoked: { trx: Knex.Transaction; userId: string; reason: string }[] = [];
  const logs: { trx: Knex.Transaction; log: NewAuditLog }[] = [];
  const passwords: { trx: Knex.Transaction; userId: string; secretHash: string }[] = [];
  const service = new UserAdminService(
    fakeDb,
    transactionRepo(trx, users, []) as unknown as UsersRepository,
    createFakeSignInMethods({ [customer.id]: ['password'] }),
    { revokeSessions: async (trx, userId, reason) => void revoked.push({ trx, userId, reason }) },
    {
      hashPassword: async (password) => `hash:${password}`,
      setPasswordHash: async (trx, userId, secretHash) =>
        void passwords.push({ trx, userId, secretHash }),
    },
    { record: async (trx, log) => void logs.push({ trx, log }) },
    { lockAssignable: async (_trx, ids) => new Set(ids) },
  );
  const audit = { actorId: admin.id, ipAddress: '127.0.0.1', requestId: 'req-1' };
  return { admin, customer, users, service, passwords, revoked, logs, audit };
}

const cinemaId = '00000000-0000-4000-8000-000000000009';

describe('UserAdminService.update', () => {
  it('changes only the fields sent and logs the difference', async () => {
    const { customer, service, audit, logs, revoked } = setup();

    const result = await service.update(customer.id, { fullName: 'Binh' }, audit);

    expect(result).toMatchObject({
      fullName: 'Binh',
      email: 'an@example.com',
      emailVerifiedAt: null,
      providers: ['password'],
    });
    expect(logs).toEqual([
      {
        trx,
        log: {
          ...audit,
          action: 'user.update',
          targetType: 'user',
          targetId: customer.id,
          changes: { fullName: ['An', 'Binh'] },
        },
      },
    ]);
    expect(revoked).toEqual([]);
  });

  it('marks a new email as verified, but not the same email sent again', async () => {
    const { customer, service, audit, logs } = setup();

    const same = await service.update(customer.id, { email: 'an@example.com' }, audit);
    expect(same.emailVerifiedAt).toBeNull();
    expect(logs).toEqual([]);

    const changed = await service.update(customer.id, { email: 'new@example.com' }, audit);
    expect(changed.emailVerifiedAt).toBeInstanceOf(Date);
    expect(logs[0]?.log.changes).toEqual({ email: ['an@example.com', 'new@example.com'] });
  });

  it('rejects an email of another user', async () => {
    const { admin, customer, service, audit, logs } = setup();

    await expect(service.update(customer.id, { email: admin.email }, audit)).rejects.toMatchObject({
      code: 'USER.EMAIL_TAKEN',
    });
    expect(logs).toEqual([]);
  });

  it('reports an email taken between the check and the write', async () => {
    const { customer, users, service, audit } = setup();
    users.updateByAdmin = async () => {
      throw Object.assign(new Error('duplicate key'), { code: '23505' });
    };

    await expect(
      service.update(customer.id, { email: 'new@example.com' }, audit),
    ).rejects.toMatchObject({ code: 'USER.EMAIL_TAKEN' });
  });

  it('returns USER.NOT_FOUND for an unknown id', async () => {
    const { service, audit } = setup();

    await expect(service.update(unknownId, { fullName: 'X' }, audit)).rejects.toMatchObject({
      code: 'USER.NOT_FOUND',
    });
  });
});

describe('UserAdminService.changeRole', () => {
  it('changes the role, signs the user out and logs it in one transaction', async () => {
    const { customer, service, audit, logs, revoked } = setup();

    const result = await service.changeRole(customer.id, 'staff', audit, cinemaId);

    expect(result.role).toBe('staff');
    expect(revoked).toEqual([{ trx, userId: customer.id, reason: 'role_changed' }]);
    expect(logs).toEqual([
      {
        trx,
        log: {
          ...audit,
          action: 'user.role_change',
          targetType: 'user',
          targetId: customer.id,
          cinemaId,
          changes: { role: ['customer', 'staff'], cinemaId: [null, cinemaId] },
        },
      },
    ]);
  });

  it('does nothing when the user already has the role', async () => {
    const { customer, service, audit, logs, revoked } = setup();

    await expect(service.changeRole(customer.id, 'customer', audit)).resolves.toMatchObject({
      role: 'customer',
    });
    expect(revoked).toEqual([]);
    expect(logs).toEqual([]);
  });

  it('refuses to change your own role', async () => {
    const { admin, service, audit } = setup();

    await expect(service.changeRole(admin.id, 'staff', audit)).rejects.toMatchObject({
      code: 'USER.CANNOT_CHANGE_OWN_ROLE',
    });
  });

  it('refuses to demote the last active admin', async () => {
    const banned = makeUser({ role: 'admin', status: 'banned' });
    const { admin, users, service, logs, revoked } = setup([banned]);

    // The caller was banned a moment ago, but their access token still works.
    await expect(
      service.changeRole(admin.id, 'staff', { actorId: banned.id }),
    ).rejects.toMatchObject({ code: 'USER.LAST_ADMIN' });
    expect((await users.findById(admin.id))?.role).toBe('admin');
    expect(revoked).toEqual([]);
    expect(logs).toEqual([]);
  });

  it('demotes an admin while another one is active', async () => {
    const other = makeUser({ role: 'admin' });
    const { service, audit } = setup([other]);

    await expect(service.changeRole(other.id, 'customer', audit)).resolves.toMatchObject({
      role: 'customer',
    });
  });

  it('returns USER.NOT_FOUND for an unknown id', async () => {
    const { service, audit } = setup();

    await expect(service.changeRole(unknownId, 'staff', audit)).rejects.toMatchObject({
      code: 'USER.NOT_FOUND',
    });
  });
});

describe('UserAdminService.ban', () => {
  it('bans the user, signs them out and logs the reason in one transaction', async () => {
    const { customer, service, audit, logs, revoked } = setup();

    const result = await service.ban(customer.id, 'Spam', audit);

    expect(result.status).toBe('banned');
    expect(revoked).toEqual([{ trx, userId: customer.id, reason: 'account_banned' }]);
    expect(logs).toEqual([
      {
        trx,
        log: {
          ...audit,
          action: 'user.ban',
          targetType: 'user',
          targetId: customer.id,
          changes: { status: ['active', 'banned'] },
          reason: 'Spam',
        },
      },
    ]);
  });

  it('works without a reason', async () => {
    const { customer, service, audit, logs } = setup();

    await service.ban(customer.id, undefined, audit);

    expect(logs[0]?.log.reason).toBeUndefined();
  });

  it('refuses to ban yourself', async () => {
    const { admin, service, audit } = setup();

    await expect(service.ban(admin.id, undefined, audit)).rejects.toMatchObject({
      code: 'USER.CANNOT_BAN_SELF',
    });
  });

  it('refuses to ban the last active admin', async () => {
    const banned = makeUser({ role: 'admin', status: 'banned' });
    const { admin, users, service, logs, revoked } = setup([banned]);

    await expect(service.ban(admin.id, undefined, { actorId: banned.id })).rejects.toMatchObject({
      code: 'USER.LAST_ADMIN',
    });
    expect((await users.findById(admin.id))?.status).toBe('active');
    expect(revoked).toEqual([]);
    expect(logs).toEqual([]);
  });

  it('reports a banned account and an unknown id', async () => {
    const banned = makeUser({ status: 'banned' });
    const { service, audit, revoked, logs } = setup([banned]);

    await expect(service.ban(banned.id, undefined, audit)).rejects.toMatchObject({
      code: 'USER.ALREADY_BANNED',
    });
    await expect(service.ban(unknownId, undefined, audit)).rejects.toMatchObject({
      code: 'USER.NOT_FOUND',
    });
    expect(revoked).toEqual([]);
    expect(logs).toEqual([]);
  });
});

describe('UserAdminService.unban', () => {
  it('activates the user and logs it', async () => {
    const banned = makeUser({ status: 'banned' });
    const { service, audit, logs, revoked } = setup([banned]);

    await expect(service.unban(banned.id, audit)).resolves.toMatchObject({ status: 'active' });
    expect(logs).toMatchObject([
      { trx, log: { action: 'user.unban', changes: { status: ['banned', 'active'] } } },
    ]);
    expect(revoked).toEqual([]);
  });

  it('reports an active account and an unknown id', async () => {
    const { customer, service, audit, logs } = setup();

    await expect(service.unban(customer.id, audit)).rejects.toMatchObject({
      code: 'USER.ALREADY_ACTIVE',
    });
    await expect(service.unban(unknownId, audit)).rejects.toMatchObject({
      code: 'USER.NOT_FOUND',
    });
    expect(logs).toEqual([]);
  });
});

describe('UserAdminService.createEmployee', () => {
  const employee = {
    email: 'letan@cinova.vn',
    fullName: 'Le Tan',
    role: 'staff',
    cinemaId,
  } as const;

  it('creates a verified account with a hashed password and logs no secret', async () => {
    const { service, audit, passwords, logs } = setup();

    const user = await service.createEmployee({ ...employee, password: 'secret-123' }, audit);

    expect(user).toMatchObject({ ...employee, status: 'active' });
    expect(user.emailVerifiedAt).toBeInstanceOf(Date);
    expect(passwords).toEqual([{ trx, userId: user.id, secretHash: 'hash:secret-123' }]);
    expect(logs).toEqual([
      {
        trx,
        log: {
          ...audit,
          action: 'user.create',
          cinemaId,
          targetType: 'user',
          targetId: user.id,
          changes: {
            email: [null, employee.email],
            fullName: [null, employee.fullName],
            role: [null, 'staff'],
            cinemaId: [null, cinemaId],
          },
        },
      },
    ]);
  });

  it('rejects a taken email', async () => {
    const { customer, service, audit, passwords, logs } = setup();

    await expect(
      service.createEmployee({ ...employee, email: customer.email, password: 'secret-123' }, audit),
    ).rejects.toMatchObject({ code: 'USER.EMAIL_TAKEN' });
    expect(passwords).toEqual([]);
    expect(logs).toEqual([]);
  });
});

describe('UserAdminService.resetPassword', () => {
  it.each(['staff', 'manager', 'admin'] as const)(
    'stores the new hash, revokes sessions and writes audit for role %s in one transaction',
    async (role) => {
      const employee = makeUser({ role });
      const { service, audit, passwords, revoked, logs } = setup([employee]);

      await service.resetPassword(employee.id, 'secret-123', audit);

      expect(passwords).toEqual([{ trx, userId: employee.id, secretHash: 'hash:secret-123' }]);
      expect(revoked).toEqual([{ trx, userId: employee.id, reason: 'password_reset' }]);
      expect(logs).toEqual([
        {
          trx,
          log: {
            ...audit,
            action: 'user.password_reset',
            targetType: 'user',
            targetId: employee.id,
          },
        },
      ]);
    },
  );

  it('returns USER.NOT_FOUND for an unknown id', async () => {
    const { service, audit, passwords } = setup();

    await expect(service.resetPassword(unknownId, 'secret-123', audit)).rejects.toMatchObject({
      code: 'USER.NOT_FOUND',
    });
    expect(passwords).toEqual([]);
  });
});
