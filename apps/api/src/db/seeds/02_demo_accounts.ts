import { AuthRepository } from '@/modules/auth/model/auth.repository';
import { hashPassword } from '@/modules/auth/services/password';
import { UsersRepository } from '@/modules/users/model/users.repository';
import { isCinemaRole, passwordSchema } from '@repo/contracts';
import type { Knex } from 'knex';
import { z } from 'zod';

const DEMO_ACCOUNTS = [
  { email: 'demo-customer@cinema.local', fullName: 'Demo Customer', role: 'customer' },
  { email: 'demo-staff@cinema.local', fullName: 'Demo Staff', role: 'staff' },
  { email: 'demo-manager@cinema.local', fullName: 'Demo Manager', role: 'manager' },
  { email: 'demo-admin@cinema.local', fullName: 'Demo Admin', role: 'admin' },
] as const;

/**
 * One account per role, for local and staging only. Never touches an existing account.
 * There is no default password: staging is public, and one of the accounts is an admin.
 */
export async function seed(knex: Knex) {
  if (!process.env.SEED_DEMO_PASSWORD) {
    console.log('Demo seed skipped: SEED_DEMO_PASSWORD is not set');
    return;
  }
  const password = passwordSchema.safeParse(process.env.SEED_DEMO_PASSWORD);
  if (!password.success) {
    throw new Error(`Demo seed: SEED_DEMO_PASSWORD: ${z.prettifyError(password.error)}`);
  }
  const secretHash = await hashPassword(password.data);

  const created = await knex.transaction(async (trx) => {
    await trx('cinemas')
      .insert({
        name: 'Rạp Demo',
        slug: 'cinema-demo',
        street_address: '1 Đường Demo',
        ward: 'Phường Demo',
        province: 'TP Hồ Chí Minh',
        status: 'active',
      })
      .onConflict('slug')
      .ignore();
    const cinema = await trx<{ id: string; slug: string; status: string }>('cinemas')
      .where({ slug: 'cinema-demo' })
      .whereNot('status', 'closed')
      .first('id');
    if (!cinema) throw new Error('Demo cinema is closed');
    let count = 0;
    for (const account of DEMO_ACCOUNTS) {
      const user = await new UsersRepository(trx).createIfEmailFree({
        ...account,
        cinemaId: isCinemaRole(account.role) ? cinema.id : null,
        emailVerifiedAt: new Date(),
      });
      if (!user) continue;
      await new AuthRepository(trx).createPasswordIdentity(user.id, secretHash);
      count += 1;
    }
    return count;
  });
  console.log(`Demo seed: created ${created} of ${DEMO_ACCOUNTS.length} accounts`);
}
