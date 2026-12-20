import { describe, expect, it } from 'vitest';
import { diffChanges } from '@/modules/audit-logs';

describe('diffChanges', () => {
  it('keeps only the listed fields that changed', () => {
    expect(
      diffChanges(
        { fullName: 'An', phone: '0901234567', role: 'staff' },
        { fullName: 'Binh', phone: '0901234567', role: 'admin' },
        ['fullName', 'phone'],
      ),
    ).toEqual({ fullName: ['An', 'Binh'] });
  });

  it('compares dates by value and stores them as ISO strings', () => {
    const at = '2026-12-01T00:00:00.000Z';
    expect(diffChanges({ at: new Date(at) }, { at: new Date(at) }, ['at'])).toEqual({});
    expect(diffChanges<{ at: Date | null }>({ at: null }, { at: new Date(at) }, ['at'])).toEqual({
      at: [null, at],
    });
  });

  it('reads undefined as null', () => {
    type Profile = { phone?: string | null };
    expect(diffChanges<Profile>({}, { phone: null }, ['phone'])).toEqual({});
    expect(diffChanges<Profile>({ phone: '0901234567' }, { phone: null }, ['phone'])).toEqual({
      phone: ['0901234567', null],
    });
  });

  it('never logs passwords or hashes', () => {
    expect(
      diffChanges(
        { password: 'a', passwordHash: 'a', secretHash: 'a' },
        { password: 'b', passwordHash: 'b', secretHash: 'b' },
        ['password', 'passwordHash', 'secretHash'],
      ),
    ).toEqual({});
  });
});
