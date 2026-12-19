import { describe, expect, it } from 'vitest';
import { ConcessionStatus, ConcessionType, type Concession } from '@/api/generated/model';
import {
  concessionFormSchema,
  concessionToFormValues,
  diffConcessionUpdate,
  EMPTY_CONCESSION_FORM_VALUES,
  toCreateConcessionRequest,
} from '@/features/concessions/concession.schema';

const sampleConcession: Concession = {
  id: '11111111-1111-4111-8111-111111111111',
  type: ConcessionType.combo,
  code: 'CB-SOLO',
  name: 'Solo Popcorn Combo',
  description: '1 regular popcorn + 1 soft drink',
  imageUrl: 'https://cdn.example.com/solo.jpg',
  price: 75000,
  status: ConcessionStatus.active,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

describe('concession.schema', () => {
  it('defaults type to combo, accepts zero and positive integer VND prices and uppercases code on create', () => {
    const parsed = concessionFormSchema.safeParse({
      ...EMPTY_CONCESSION_FORM_VALUES,
      code: '  cb-free  ',
      name: 'Free Promo Combo',
      price: '0',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(toCreateConcessionRequest(parsed.data)).toEqual({
        code: 'CB-FREE',
        type: 'combo',
        name: 'Free Promo Combo',
        price: 0,
        status: ConcessionStatus.active,
      });
    }
  });

  it.each(['food', 'drink', 'combo'] as const)('accepts concession type %s on create', (type) => {
    const parsed = concessionFormSchema.safeParse({
      ...EMPTY_CONCESSION_FORM_VALUES,
      code: `ITEM_${type}`,
      type,
      name: `Sample ${type}`,
      price: '35000',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(toCreateConcessionRequest(parsed.data).type).toBe(type);
    }
  });

  it.each(['-1000', '-1', '75000.5', '75000,5', 'abc', ''])('rejects invalid price %j', (price) => {
    const parsed = concessionFormSchema.safeParse({
      ...EMPTY_CONCESSION_FORM_VALUES,
      code: 'CB-A',
      name: 'Item A',
      price,
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.some((i) => i.path[0] === 'price')).toBe(true);
    }
  });

  it('rejects non-http image URLs', () => {
    const parsed = concessionFormSchema.safeParse({
      ...EMPTY_CONCESSION_FORM_VALUES,
      code: 'CB-A',
      name: 'Item A',
      price: '50000',
      imageUrl: 'javascript:alert(1)',
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.some((i) => i.path[0] === 'imageUrl')).toBe(true);
    }
  });

  it('diffs only modified fields including type and sends null to clear description and imageUrl', () => {
    const values = concessionToFormValues(sampleConcession);
    expect(diffConcessionUpdate(sampleConcession, values)).toEqual({});

    expect(
      diffConcessionUpdate(sampleConcession, {
        ...values,
        type: 'food',
        price: '99000',
        description: '',
        imageUrl: '',
        status: ConcessionStatus.inactive,
      }),
    ).toEqual({
      type: 'food',
      price: 99000,
      description: null,
      imageUrl: null,
      status: ConcessionStatus.inactive,
    });
  });
});
