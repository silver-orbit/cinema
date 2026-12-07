import bcrypt from 'bcrypt';
import type { Knex } from 'knex';
import { z } from 'zod';

const PASSWORD_MAX_BYTES = 72;
const BCRYPT_COST = 12;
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
    const [admin] = await trx('users')
      .insert({ email, full_name: name, role: 'admin', email_verified_at: trx.fn.now() })
      .onConflict('email')
      .ignore()
      .returning<{ id: string }[]>('id');
    if (!admin) return false;

    await trx('auth_identities').insert({
      user_id: admin.id,
      provider: 'password',
      subject: admin.id,
      secret_hash: await bcrypt.hash(password, BCRYPT_COST),
    });
    return true;
  });
  console.log(created ? 'Admin seed: created account' : 'Admin seed: account already exists');
}
