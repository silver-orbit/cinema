import { AuthRepository } from '@/modules/auth/model/auth.repository';
import { hashPassword } from '@/modules/auth/services/password';
import { UsersRepository } from '@/modules/users/model/users.repository';
import { PASSWORD_MAX_BYTES } from '@repo/contracts';
import type { Knex } from 'knex';
import { z } from 'zod';

const adminSchema = z.object({
  SEED_ADMIN_EMAIL: z.email().max(254).toLowerCase(),
  SEED_ADMIN_PASSWORD: z
    .string()
    .min(8)
    .refine((value) => Buffer.byteLength(value) <= PASSWORD_MAX_BYTES, {
      message: `at most ${PASSWORD_MAX_BYTES} bytes`,
    }),
  SEED_ADMIN_NAME: z.string().trim().min(1).max(100).default('Admin'),
});

/** The first admin. Skipped when unset; never touches an existing account. */
export async function seed(knex: Knex) {
  if (!process.env.SEED_ADMIN_EMAIL && !process.env.SEED_ADMIN_PASSWORD) {
    console.log('Admin seed skipped: SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are not set');
    return;
  }
  const parsed = adminSchema.safeParse(process.env);
  if (!parsed.success) throw new Error(`Admin seed: ${z.prettifyError(parsed.error)}`);
  const {
    SEED_ADMIN_EMAIL: email,
    SEED_ADMIN_PASSWORD: password,
    SEED_ADMIN_NAME: name,
  } = parsed.data;

  const created = await knex.transaction(async (trx) => {
    const admin = await new UsersRepository(trx).createIfEmailFree({
      email,
      fullName: name,
      role: 'admin',
      emailVerifiedAt: new Date(),
    });
    if (!admin) return false;
    await new AuthRepository(trx).createPasswordIdentity(admin.id, await hashPassword(password));
    return true;
  });
  console.log(created ? 'Admin seed: created account' : 'Admin seed: account already exists');
}
