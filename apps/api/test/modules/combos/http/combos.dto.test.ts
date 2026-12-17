import { describe, expect, it } from 'vitest';
import {
  createComboBodySchema,
  listCombosQuerySchema,
  toComboDto,
  updateComboBodySchema,
} from '@/modules/combos/http/combos.dto';
import { COMBO_MAX_PRICE, type Combo } from '@/modules/combos/model/combos.model';

describe('combos DTO schemas', () => {
  it('validates create payload, normalizes code, allows zero price, and strips cinema-level or unknown fields', () => {
    const parsed = createComboBodySchema.parse({
      code: '  cb-free  ',
      name: '  Free Promo Combo  ',
      description: '  Complimentary voucher combo  ',
      imageUrl: 'https://cdn.example.com/combos/free.webp',
      price: 0,
      id: '00000000-0000-4000-8000-000000000999',
      cinemaId: '00000000-0000-4000-8000-000000000888',
      priceOverride: 20_000,
      active: true,
    });

    expect(parsed).toEqual({
      code: 'CB-FREE',
      name: 'Free Promo Combo',
      description: 'Complimentary voucher combo',
      imageUrl: 'https://cdn.example.com/combos/free.webp',
      price: 0,
    });
  });

  it.each([-1, -50_000, 19_999.5, Number.NaN, COMBO_MAX_PRICE + 1, '50000'])(
    'rejects invalid VND price %p on create and update',
    (invalidPrice) => {
      expect(
        createComboBodySchema.safeParse({
          code: 'CB-1',
          name: 'Combo 1',
          price: invalidPrice,
        }).success,
      ).toBe(false);

      expect(updateComboBodySchema.safeParse({ price: invalidPrice }).success).toBe(false);
    },
  );

  it.each([
    'not-a-url',
    'popcorn.jpg',
    '',
    'ftp://cdn.example.com/combo.png',
    'javascript:alert(1)',
    `https://cdn.example.com/${'a'.repeat(2050)}.png`,
  ])('rejects invalid imageUrl %p while accepting http(s) URLs and null', (invalidUrl) => {
    expect(
      createComboBodySchema.safeParse({
        code: 'CB-1',
        name: 'Combo 1',
        price: 50_000,
        imageUrl: invalidUrl,
      }).success,
    ).toBe(false);

    expect(updateComboBodySchema.safeParse({ imageUrl: invalidUrl }).success).toBe(false);
  });

  it('accepts http/https imageUrl and null to clear description or imageUrl on PATCH', () => {
    expect(
      updateComboBodySchema.parse({
        description: null,
        imageUrl: 'http://localhost:9000/combos/a.png',
      }),
    ).toEqual({
      description: null,
      imageUrl: 'http://localhost:9000/combos/a.png',
    });

    expect(updateComboBodySchema.parse({ imageUrl: null, status: 'inactive' })).toEqual({
      imageUrl: null,
      status: 'inactive',
    });
  });

  it('rejects empty PATCH body or PATCH body containing only unwhitelisted fields', () => {
    expect(updateComboBodySchema.safeParse({}).success).toBe(false);
    expect(
      updateComboBodySchema.safeParse({
        id: '00000000-0000-4000-8000-000000000111',
        cinemaId: '00000000-0000-4000-8000-000000000222',
        priceOverride: 10_000,
        active: false,
      }).success,
    ).toBe(false);
  });

  it('parses list query filters and defaults sort to createdAt:desc', () => {
    expect(listCombosQuerySchema.parse({ q: '  popcorn  ', status: 'active' })).toEqual({
      page: 1,
      limit: 20,
      q: 'popcorn',
      status: 'active',
      sort: ['createdAt:desc'],
    });
  });

  it('whitelists response fields in toComboDto', () => {
    const date = new Date('2026-12-17T01:00:00.000Z');
    const entity = {
      id: '00000000-0000-4000-8000-000000000101',
      code: 'CB-SOLO',
      name: 'Combo Solo',
      description: null,
      imageUrl: null,
      price: 75_000,
      status: 'active',
      createdAt: date,
      updatedAt: date,
      cinemaId: 'leaked',
      priceOverride: 0,
    } as Combo & { cinemaId: string; priceOverride: number };

    expect(toComboDto(entity)).toEqual({
      id: '00000000-0000-4000-8000-000000000101',
      code: 'CB-SOLO',
      name: 'Combo Solo',
      description: null,
      imageUrl: null,
      price: 75_000,
      status: 'active',
      createdAt: '2026-12-17T01:00:00.000Z',
      updatedAt: '2026-12-17T01:00:00.000Z',
    });
  });
});
