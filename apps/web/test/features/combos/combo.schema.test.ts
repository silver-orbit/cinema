import { describe, expect, it } from 'vitest';
import { ComboStatus, type Combo } from '@/api/generated/model';
import {
  comboFormSchema,
  comboToFormValues,
  diffComboUpdate,
  EMPTY_COMBO_FORM_VALUES,
  toCreateComboRequest,
} from '@/features/combos/combo.schema';

const sampleCombo: Combo = {
  id: '11111111-1111-4111-8111-111111111111',
  code: 'COMBO_SOLO',
  name: 'Solo Popcorn Combo',
  description: '1 regular popcorn + 1 soft drink',
  imageUrl: 'https://cdn.example.com/solo.jpg',
  price: 75000,
  status: ComboStatus.active,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

describe('combo.schema', () => {
  it('accepts zero and positive integer VND prices and uppercases code on create', () => {
    const parsed = comboFormSchema.safeParse({
      ...EMPTY_COMBO_FORM_VALUES,
      code: '  combo_free  ',
      name: 'Free Promo Combo',
      price: '0',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(toCreateComboRequest(parsed.data)).toEqual({
        code: 'COMBO_FREE',
        name: 'Free Promo Combo',
        price: 0,
        status: ComboStatus.active,
      });
    }
  });

  it.each(['-1000', '-1', '75000.5', '75000,5', 'abc', ''])('rejects invalid price %j', (price) => {
    const parsed = comboFormSchema.safeParse({
      ...EMPTY_COMBO_FORM_VALUES,
      code: 'COMBO_A',
      name: 'Combo A',
      price,
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.some((i) => i.path[0] === 'price')).toBe(true);
    }
  });

  it('rejects non-http image URLs', () => {
    const parsed = comboFormSchema.safeParse({
      ...EMPTY_COMBO_FORM_VALUES,
      code: 'COMBO_A',
      name: 'Combo A',
      price: '50000',
      imageUrl: 'javascript:alert(1)',
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.some((i) => i.path[0] === 'imageUrl')).toBe(true);
    }
  });

  it('diffs only modified fields and sends null to clear description and imageUrl', () => {
    const values = comboToFormValues(sampleCombo);
    expect(diffComboUpdate(sampleCombo, values)).toEqual({});

    expect(
      diffComboUpdate(sampleCombo, {
        ...values,
        price: '99000',
        description: '',
        imageUrl: '',
        status: ComboStatus.inactive,
      }),
    ).toEqual({
      price: 99000,
      description: null,
      imageUrl: null,
      status: ComboStatus.inactive,
    });
  });
});
