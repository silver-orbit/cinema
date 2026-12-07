import bcrypt from 'bcrypt';
import { afterEach, describe, expect, it } from 'vitest';
import { seed as seedAdmin } from '@/db/seeds/01_admin';
import { useTestDb } from './database';
import { makeUser } from './factories/users';

const ctx = useTestDb();

describe('admin seed', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('creates the admin once and leaves it alone afterwards', async () => {
    process.env.SEED_ADMIN_EMAIL = 'Admin@Example.com';
    process.env.SEED_ADMIN_PASSWORD = 'admin-password';

    await seedAdmin(ctx.db);
    process.env.SEED_ADMIN_PASSWORD = 'another-password';
    await seedAdmin(ctx.db);

    const admins = await ctx.db<{ id: string; role: string }>('users').where({ role: 'admin' });
    expect(admins).toHaveLength(1);
    expect(admins[0]).toMatchObject({ email: 'admin@example.com' });
    const [identity] = await ctx
      .db<{ user_id: string; secret_hash: string }>('auth_identities')
      .where({ user_id: admins[0].id });
    expect(await bcrypt.compare('admin-password', identity.secret_hash)).toBe(true);
  });

  it('leaves an existing customer and their credentials unchanged', async () => {
    const customer = makeUser();
    await ctx.db('users').insert(customer);
    process.env.SEED_ADMIN_EMAIL = customer.email;
    process.env.SEED_ADMIN_PASSWORD = 'admin-password';

    await seedAdmin(ctx.db);

    expect(await ctx.db('users').where({ id: customer.id }).first()).toMatchObject({
      role: 'customer',
      email_verified_at: null,
    });
    expect(await ctx.db('auth_identities').where({ user_id: customer.id })).toEqual([]);
  });

  it('refuses a partial or invalid configuration', async () => {
    process.env.SEED_ADMIN_EMAIL = 'admin@example.com';
    delete process.env.SEED_ADMIN_PASSWORD;
    await expect(seedAdmin(ctx.db)).rejects.toThrow(/SEED_ADMIN_PASSWORD/);

    process.env.SEED_ADMIN_PASSWORD = 'short';
    await expect(seedAdmin(ctx.db)).rejects.toThrow(/SEED_ADMIN_PASSWORD/);
  });
});
