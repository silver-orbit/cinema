import { UnauthorizedException } from '@repo/backend';
import { describe, expect, it } from 'vitest';
import type { UsersRepository } from '@/modules/users';
import { ProfileService } from '@/modules/users/services/profile.service';
import { createFakeSignInMethods } from './fakes/sign-in-methods';
import { createFakeUsersRepository } from './fakes/users.repository';
import { makeUser } from './factories/users';

const withPassword = makeUser({ phone: '0901234567', dateOfBirth: '2000-02-29' });
const googleOnly = makeUser();
const unknownId = '00000000-0000-4000-8000-000000000099';

function createService() {
  const repository = createFakeUsersRepository([withPassword, googleOnly]);
  const signInMethods = createFakeSignInMethods({
    [withPassword.id]: ['google', 'password'],
    [googleOnly.id]: ['google'],
  });
  return new ProfileService(repository as unknown as UsersRepository, signInMethods);
}

describe('ProfileService', () => {
  it('returns the profile with whether a password is set', async () => {
    const service = createService();

    await expect(service.get(withPassword.id)).resolves.toMatchObject({
      id: withPassword.id,
      hasPassword: true,
    });
    await expect(service.get(googleOnly.id)).resolves.toMatchObject({ hasPassword: false });
  });

  it('treats a token whose user does not exist as unauthorized', async () => {
    await expect(createService().get(unknownId)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(createService().update(unknownId, { fullName: 'An' })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('changes only the fields sent', async () => {
    const profile = await createService().update(withPassword.id, { fullName: 'An' });

    expect(profile).toMatchObject({
      fullName: 'An',
      phone: '0901234567',
      dateOfBirth: '2000-02-29',
      hasPassword: true,
    });
  });

  it('clears fields sent as null', async () => {
    const profile = await createService().update(withPassword.id, {
      phone: null,
      dateOfBirth: null,
    });

    expect(profile).toMatchObject({
      fullName: withPassword.fullName,
      phone: null,
      dateOfBirth: null,
    });
  });
});
