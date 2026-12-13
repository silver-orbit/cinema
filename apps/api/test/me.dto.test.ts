import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  confirmEmailChangeBodySchema,
  requestEmailChangeBodySchema,
  toMeDto,
  updateMeBodySchema,
} from '@/modules/users/http/me.dto';
import { todayInVietnam } from '@/modules/users/http/profile-fields';
import { makeUser } from './factories/users';

const parse = (body: unknown) => updateMeBodySchema.safeParse(body);

describe('PATCH /me body', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // 2026-12-08 in Vietnam, still 2026-12-07 in UTC.
    vi.setSystemTime(new Date('2026-12-07T20:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it.each(['0901234567', '+84901234567', ' 0901234567 '])('accepts the phone %j', (phone) => {
    expect(parse({ phone }).data).toEqual({ phone: phone.trim() });
  });

  it.each(['090123456', '09012345678', '+849012345678', '84901234567', '09012345ab', ''])(
    'rejects the phone %j',
    (phone) => {
      expect(parse({ phone }).success).toBe(false);
    },
  );

  it('clears the phone and the date of birth with null', () => {
    expect(parse({ phone: null, dateOfBirth: null }).data).toEqual({
      phone: null,
      dateOfBirth: null,
    });
  });

  it('accepts today in Vietnam as a date of birth, but not tomorrow', () => {
    expect(parse({ dateOfBirth: '2026-12-08' }).success).toBe(true);
    expect(parse({ dateOfBirth: '2026-12-09' }).success).toBe(false);
  });

  it.each(['1899-12-31', '2001-02-30', '08/12/2000', '2000-1-1'])(
    'rejects the date of birth %j',
    (dateOfBirth) => {
      expect(parse({ dateOfBirth }).success).toBe(false);
    },
  );

  it('accepts 1900-01-01 and a leap day', () => {
    expect(parse({ dateOfBirth: '1900-01-01' }).success).toBe(true);
    expect(parse({ dateOfBirth: '2000-02-29' }).success).toBe(true);
  });

  it('trims the full name and keeps it between 1 and 100 characters', () => {
    expect(parse({ fullName: '  Lê Thanh Châu  ' }).data).toEqual({ fullName: 'Lê Thanh Châu' });
    expect(parse({ fullName: '   ' }).success).toBe(false);
    expect(parse({ fullName: 'a'.repeat(100) }).success).toBe(true);
    expect(parse({ fullName: 'a'.repeat(101) }).success).toBe(false);
  });

  it('rejects an empty body', () => {
    expect(parse({}).success).toBe(false);
  });

  it('drops fields a user may not change here', () => {
    const body = { fullName: 'An', role: 'admin', status: 'banned', email: 'x@example.com' };

    expect(parse(body).data).toEqual({ fullName: 'An' });
    expect(parse({ role: 'admin' }).success).toBe(false);
  });
});

describe('todayInVietnam', () => {
  it('uses the Vietnam date, seven hours ahead of UTC', () => {
    expect(todayInVietnam(new Date('2026-12-07T16:59:59Z'))).toBe('2026-12-07');
    expect(todayInVietnam(new Date('2026-12-07T17:00:00Z'))).toBe('2026-12-08');
  });
});

describe('toMeDto', () => {
  it('exposes the profile fields only', () => {
    const user = makeUser({ phone: '0901234567', dateOfBirth: '2000-02-29' });

    expect(toMeDto({ ...user, hasPassword: true })).toEqual({
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      phone: '0901234567',
      dateOfBirth: '2000-02-29',
      role: 'customer',
      emailVerified: true,
      hasPassword: true,
      createdAt: '2026-12-01T00:00:00.000Z',
    });
  });

  it('reports a Google-only user without a verified email', () => {
    const dto = toMeDto({ ...makeUser({ emailVerifiedAt: null }), hasPassword: false });

    expect(dto).toMatchObject({ emailVerified: false, hasPassword: false });
  });
});

describe('POST /me/email and POST /me/email/confirm bodies', () => {
  it('trims and lowercases newEmail', () => {
    expect(
      requestEmailChangeBodySchema.safeParse({ newEmail: '  An.Nguyen@Example.COM  ' }),
    ).toEqual({
      success: true,
      data: { newEmail: 'an.nguyen@example.com' },
    });
    expect(requestEmailChangeBodySchema.safeParse({ newEmail: 'not-an-email' }).success).toBe(
      false,
    );
  });

  it('accepts a 6-digit OTP code and rejects malformed codes', () => {
    expect(confirmEmailChangeBodySchema.safeParse({ code: '004812' })).toEqual({
      success: true,
      data: { code: '004812' },
    });
    for (const code of ['', '12345', '1234567', '12345a', ' 123456']) {
      expect(confirmEmailChangeBodySchema.safeParse({ code }).success).toBe(false);
    }
  });
});
