import { describe, expect, it } from 'vitest';
import {
  createProfileSchema,
  diffProfileValues,
  hasProfileChanges,
  type ProfileFormValues,
} from '@/features/account/profile.schema';

const TODAY = '2026-12-12';
const schema = createProfileSchema(TODAY);

describe('createProfileSchema', () => {
  it('accepts valid Vietnamese phone numbers and empty string, rejecting invalid formats', () => {
    const base = { fullName: 'Nguyen Van A', dateOfBirth: '' };

    expect(schema.safeParse({ ...base, phone: '0901234567' }).success).toBe(true);
    expect(schema.safeParse({ ...base, phone: '+84901234567' }).success).toBe(true);
    expect(schema.safeParse({ ...base, phone: '' }).success).toBe(true);

    for (const bad of ['1234567890', '09012345', '09012345678', '+840901234567', '090-123-4567']) {
      const result = schema.safeParse({ ...base, phone: bad });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.path).toEqual(['phone']);
    }
  });

  it('rejects future dates, dates before 1900-01-01, and invalid calendar dates', () => {
    const base = { fullName: 'Nguyen Van A', phone: '' };

    expect(schema.safeParse({ ...base, dateOfBirth: '' }).success).toBe(true);
    expect(schema.safeParse({ ...base, dateOfBirth: '1900-01-01' }).success).toBe(true);
    expect(schema.safeParse({ ...base, dateOfBirth: '2000-02-29' }).success).toBe(true);
    expect(schema.safeParse({ ...base, dateOfBirth: TODAY }).success).toBe(true);

    for (const bad of ['2026-12-13', '1899-12-31', '2025-02-29', '12/12/2000']) {
      const result = schema.safeParse({ ...base, dateOfBirth: bad });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.path).toEqual(['dateOfBirth']);
    }
  });

  it('validates full name length between 1 and 100 trimmed characters', () => {
    const base = { phone: '', dateOfBirth: '' };

    expect(schema.safeParse({ ...base, fullName: '   ' }).success).toBe(false);
    expect(schema.safeParse({ ...base, fullName: 'A' }).success).toBe(true);
    expect(schema.safeParse({ ...base, fullName: 'A'.repeat(100) }).success).toBe(true);
    expect(schema.safeParse({ ...base, fullName: 'A'.repeat(101) }).success).toBe(false);
  });
});

describe('diffProfileValues', () => {
  const initial: ProfileFormValues = {
    fullName: 'Nguyen Van A',
    phone: '0901234567',
    dateOfBirth: '1999-05-20',
  };

  it('returns an empty object when normalized values have not changed', () => {
    const sameWithSpaces: ProfileFormValues = {
      fullName: '  Nguyen Van A  ',
      phone: ' 0901234567 ',
      dateOfBirth: '1999-05-20',
    };

    expect(diffProfileValues(initial, sameWithSpaces)).toEqual({});
    expect(hasProfileChanges(initial, sameWithSpaces)).toBe(false);
  });

  it('includes only the fields that changed', () => {
    const patch = diffProfileValues(initial, { ...initial, fullName: '  Tran Huu Tai  ' });

    expect(patch).toEqual({ fullName: 'Tran Huu Tai' });
    expect(hasProfileChanges(initial, { ...initial, fullName: 'Tran Huu Tai' })).toBe(true);
  });

  it('sends null when clearing phone or date of birth', () => {
    const patch = diffProfileValues(initial, {
      ...initial,
      phone: '',
      dateOfBirth: '',
    });

    expect(patch).toEqual({ phone: null, dateOfBirth: null });
  });
});
