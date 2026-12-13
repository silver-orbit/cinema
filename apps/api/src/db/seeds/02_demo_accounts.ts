import type { Knex } from 'knex';
import { AuthRepository } from '@/modules/auth/model/auth.repository';
import { hashPassword } from '@/modules/auth/services/password';
import { UsersRepository } from '@/modules/users';

/** Public: it is in the README. */
const DEMO_PASSWORD = 'demo12345';
const DEMO_ACCOUNTS = [
  { email: 'demo-customer@cinema.local', fullName: 'Demo Customer', role: 'customer' },
  { email: 'demo-staff@cinema.local', fullName: 'Demo Staff', role: 'staff' },
  { email: 'demo-manager@cinema.local', fullName: 'Demo Manager', role: 'manager' },
  { email: 'demo-admin@cinema.local', fullName: 'Demo Admin', role: 'admin' },
] as const;

/** One account per role, for local and staging only. Never touches an existing account. */
export async function seed(knex: Knex) {
  // Opt-in, because the staging and production images both run with NODE_ENV=production.
  if (process.env.SEED_DEMO_ACCOUNTS !== 'true') {
    console.log('Demo seed skipped: SEED_DEMO_ACCOUNTS is not "true"');
    return;
  }
  const secretHash = await hashPassword(DEMO_PASSWORD);

  const created = await knex.transaction(async (trx) => {
    let count = 0;
    for (const account of DEMO_ACCOUNTS) {
      const user = await new UsersRepository(trx).createIfEmailFree({
        ...account,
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
