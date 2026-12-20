import { describe, expect, it } from 'vitest';
import {
  cinemaConcessionFormSchema,
  hasCinemaConcessionChanges,
  offeringToFormValues,
  parseCinemaConcessionsPage,
  toUpsertCinemaConcessionRequest,
} from '@/features/concessions/cinema-concession.schema';
import { CONCESSION_MAX_PRICE } from '@/features/concessions/concession.schema';

const CONCESSION_ID = '11111111-1111-4111-8111-111111111111';

describe('cinemaConcessionFormSchema & toUpsertCinemaConcessionRequest', () => {
  it('allows inherit mode and sends priceOverride: null', () => {
    const parsed = cinemaConcessionFormSchema.parse({
      concessionId: CONCESSION_ID,
      priceMode: 'inherit',
      priceOverride: '',
      active: true,
    });
    expect(toUpsertCinemaConcessionRequest(parsed)).toEqual({
      active: true,
      priceOverride: null,
    });
  });

  it('allows override mode with 0 (free) and positive VND integers', () => {
    const free = cinemaConcessionFormSchema.parse({
      concessionId: CONCESSION_ID,
      priceMode: 'override',
      priceOverride: '0',
      active: true,
    });
    expect(toUpsertCinemaConcessionRequest(free)).toEqual({
      active: true,
      priceOverride: 0,
    });

    const custom = cinemaConcessionFormSchema.parse({
      concessionId: CONCESSION_ID,
      priceMode: 'override',
      priceOverride: ' 65000 ',
      active: false,
    });
    expect(toUpsertCinemaConcessionRequest(custom)).toEqual({
      active: false,
      priceOverride: 65000,
    });
  });

  it('rejects invalid concessionId and invalid override prices', () => {
    expect(
      cinemaConcessionFormSchema.safeParse({
        concessionId: '',
        priceMode: 'inherit',
        priceOverride: '',
        active: true,
      }).success,
    ).toBe(false);

    for (const bad of ['', '-500', '45.5', '45,000', 'abc', String(CONCESSION_MAX_PRICE + 1)]) {
      const result = cinemaConcessionFormSchema.safeParse({
        concessionId: CONCESSION_ID,
        priceMode: 'override',
        priceOverride: bad,
        active: true,
      });
      expect(result.success).toBe(false);
    }
  });
});

describe('offeringToFormValues & hasCinemaConcessionChanges', () => {
  it('distinguishes null (inherit), 0 (free override), and positive overrides', () => {
    const inherited = {
      cinemaId: '22222222-2222-4222-8222-222222222222',
      concessionId: CONCESSION_ID,
      type: 'combo' as const,
      code: 'CB-DUO',
      name: 'Duo Combo',
      description: null,
      imageUrl: null,
      catalogPrice: 129000,
      priceOverride: null,
      effectivePrice: 129000,
      active: true,
      concessionStatus: 'active' as const,
      createdAt: '2026-12-18T00:00:00Z',
      updatedAt: '2026-12-18T00:00:00Z',
    };

    const formInherited = offeringToFormValues(inherited);
    expect(formInherited).toEqual({
      concessionId: CONCESSION_ID,
      priceMode: 'inherit',
      priceOverride: '',
      active: true,
    });
    expect(hasCinemaConcessionChanges(inherited, formInherited)).toBe(false);
    expect(
      hasCinemaConcessionChanges(inherited, {
        ...formInherited,
        priceMode: 'override',
        priceOverride: '0',
      }),
    ).toBe(true);

    const freeOffering = { ...inherited, priceOverride: 0, effectivePrice: 0 };
    const formFree = offeringToFormValues(freeOffering);
    expect(formFree.priceMode).toBe('override');
    expect(formFree.priceOverride).toBe('0');
    expect(hasCinemaConcessionChanges(freeOffering, formFree)).toBe(false);
    expect(
      hasCinemaConcessionChanges(freeOffering, {
        ...formFree,
        priceMode: 'inherit',
        priceOverride: '',
      }),
    ).toBe(true);
    expect(hasCinemaConcessionChanges(freeOffering, { ...formFree, active: false })).toBe(true);
  });
});

describe('parseCinemaConcessionsPage', () => {
  it('parses positive integers and defaults invalid values to 1', () => {
    expect(parseCinemaConcessionsPage(new URLSearchParams(''))).toBe(1);
    expect(parseCinemaConcessionsPage(new URLSearchParams('page=3'))).toBe(3);
    expect(parseCinemaConcessionsPage(new URLSearchParams('page=0'))).toBe(1);
    expect(parseCinemaConcessionsPage(new URLSearchParams('page=-2'))).toBe(1);
    expect(parseCinemaConcessionsPage(new URLSearchParams('page=abc'))).toBe(1);
  });
});
