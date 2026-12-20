import bcrypt from 'bcrypt';
import { afterEach, describe, expect, it } from 'vitest';
import { seed as seedDemo } from '@/db/seeds/02_demo_accounts';
import { useTestDb } from '@test/support/database';

const ctx = useTestDb();

describe('demo seed', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('does nothing without SEED_DEMO_PASSWORD', async () => {
    delete process.env.SEED_DEMO_PASSWORD;

    await seedDemo(ctx.db);

    expect(await ctx.db('users')).toHaveLength(0);
  });

  it('creates one verified account per role, once', async () => {
    process.env.SEED_DEMO_PASSWORD = 'demo-password';

    await seedDemo(ctx.db);
    await seedDemo(ctx.db);

    const users = await ctx
      .db<{ role: string; email_verified_at: Date | null }>('users')
      .select('role', 'email_verified_at');
    expect(users.map(({ role }) => role).sort()).toEqual(['admin', 'customer', 'manager', 'staff']);
    expect(users.every((user) => user.email_verified_at !== null)).toBe(true);
    const identities = await ctx.db<{ secret_hash: string }>('auth_identities');
    expect(identities).toHaveLength(4);
    expect(await bcrypt.compare('demo-password', identities[0].secret_hash)).toBe(true);
  });

  it('refuses a short password', async () => {
    process.env.SEED_DEMO_PASSWORD = 'short';

    await expect(seedDemo(ctx.db)).rejects.toThrow(/SEED_DEMO_PASSWORD/);
    expect(await ctx.db('users')).toHaveLength(0);
  });
});
