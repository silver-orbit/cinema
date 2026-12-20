import type { UsersRepository } from '@/modules/users/model/users.repository';
import { ProfileService } from '@/modules/users/services/profile.service';
import { UnauthorizedException } from '@repo/backend';
import { makeUser } from '@test/support/factories/users';
import { createFakeUsersRepository } from '@test/support/fakes/users.repository';
import { describe, expect, it } from 'vitest';

const customer = makeUser({ phone: '0901234567', dateOfBirth: '2000-02-29' });
const unknownId = '00000000-0000-4000-8000-000000000099';

function createService() {
  const repository = createFakeUsersRepository([customer]);
  return new ProfileService(repository as unknown as UsersRepository);
}

describe('ProfileService', () => {
  it('returns the signed-in user profile', async () => {
    const service = createService();

    await expect(service.get(customer.id)).resolves.toMatchObject({
      id: customer.id,
      email: customer.email,
      fullName: customer.fullName,
    });
  });

  it('treats a token whose user does not exist as unauthorized', async () => {
    await expect(createService().get(unknownId)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(createService().update(unknownId, { fullName: 'An' })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('changes only the fields sent', async () => {
    const profile = await createService().update(customer.id, { fullName: 'An' });

    expect(profile).toMatchObject({
      fullName: 'An',
      phone: '0901234567',
      dateOfBirth: '2000-02-29',
    });
  });

  it('clears fields sent as null', async () => {
    const profile = await createService().update(customer.id, {
      phone: null,
      dateOfBirth: null,
    });

    expect(profile).toMatchObject({
      fullName: customer.fullName,
      phone: null,
      dateOfBirth: null,
    });
  });
});
