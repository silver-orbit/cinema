import { describe, expect, it } from 'vitest';
import {
  diffPriceList,
  priceListDefaults,
  priceListFormSchema,
  toCreatePayload,
  type PriceListFormValues,
} from '@/features/pricing/price-list.schema';
import { CINEMA_ID, makeDetail } from './pricing.mocks';

const base: PriceListFormValues = {
  name: 'December',
  scope: 'chain',
  cinemaId: '',
  validFrom: '2026-12-01',
  validTo: '2026-12-31',
  active: true,
  seatPrices: { STD: '80000', VIP: '' },
  dimensionSurcharges: { '2D': '0', '3D': '' },
  experienceSurcharges: { STANDARD: '', IMAX: '', '4DX': '', SCREENX: '' },
  weekdaySurcharges: { '1': '', '2': '', '3': '', '4': '', '5': '', '6': '', '7': '15000' },
};

describe('priceListFormSchema', () => {
  it('accepts a complete form', () => {
    expect(priceListFormSchema.safeParse(base).success).toBe(true);
  });

  it.each(['abc', '1.5', '-5', '2147483648', '1e5'])('rejects amount %s', (amount) => {
    const res = priceListFormSchema.safeParse({
      ...base,
      seatPrices: { STD: amount },
    });
    expect(res.success).toBe(false);
  });

  it('accepts an empty cell (inherit) and 0 (free)', () => {
    expect(priceListFormSchema.safeParse({ ...base, seatPrices: { STD: '' } }).success).toBe(true);
    expect(priceListFormSchema.safeParse({ ...base, seatPrices: { STD: '0' } }).success).toBe(true);
  });

  it('rejects non-calendar dates and end before start', () => {
    expect(priceListFormSchema.safeParse({ ...base, validFrom: '2026-02-30' }).success).toBe(false);
    expect(priceListFormSchema.safeParse({ ...base, validTo: '0000-01-01' }).success).toBe(false);
    expect(priceListFormSchema.safeParse({ ...base, validTo: '2026-11-30' }).success).toBe(false);
    expect(priceListFormSchema.safeParse({ ...base, validTo: '' }).success).toBe(true);
  });

  it('requires a cinema for a cinema-scoped list', () => {
    expect(priceListFormSchema.safeParse({ ...base, scope: 'cinema', cinemaId: '' }).success).toBe(
      false,
    );
    expect(
      priceListFormSchema.safeParse({ ...base, scope: 'cinema', cinemaId: CINEMA_ID }).success,
    ).toBe(true);
  });
});

describe('toCreatePayload', () => {
  it('sends only non-empty rows, cinemaId null and validTo null', () => {
    expect(toCreatePayload({ ...base, validTo: '' })).toEqual({
      name: 'December',
      cinemaId: null,
      validFrom: '2026-12-01',
      validTo: null,
      active: true,
      seatPrices: [{ seatTypeCode: 'STD', amount: 80000 }],
      dimensionSurcharges: [{ dimension: '2D', amount: 0 }],
      experienceSurcharges: [],
      weekdaySurcharges: [{ weekday: 7, amount: 15000 }],
    });
  });

  it('sends the picked cinema for a cinema list', () => {
    const payload = toCreatePayload({ ...base, scope: 'cinema', cinemaId: CINEMA_ID });
    expect(payload.cinemaId).toBe(CINEMA_ID);
  });
});

describe('priceListDefaults + diffPriceList', () => {
  const detail = makeDetail();

  it('defaults round-trip to an empty patch', () => {
    const values = priceListDefaults(detail);
    expect(values).toMatchObject({
      name: 'Default ticket prices',
      scope: 'chain',
      cinemaId: '',
      validFrom: '2026-01-01',
      validTo: '',
      seatPrices: { STD: '80000', VIP: '120000' },
      weekdaySurcharges: { '7': '10000' },
    });
    expect(diffPriceList(detail, values)).toEqual({});
  });

  it('sends only changed top-level fields', () => {
    const values = priceListDefaults(detail);
    const patch = diffPriceList(detail, { ...values, name: 'Renamed', active: false });
    expect(patch).toEqual({ name: 'Renamed', active: false });
  });

  it('sends a group only when it changed, [] when cleared', () => {
    const values = priceListDefaults(detail);
    const changed = diffPriceList(detail, {
      ...values,
      seatPrices: { ...values.seatPrices, VIP: '150000' },
    });
    expect(changed).toEqual({
      seatPrices: [
        { seatTypeCode: 'STD', amount: 80000 },
        { seatTypeCode: 'VIP', amount: 150000 },
      ],
    });
    const cleared = diffPriceList(detail, { ...values, weekdaySurcharges: {} });
    expect(cleared).toEqual({ weekdaySurcharges: [] });
  });

  it('sends cinemaId null when switching a cinema list back to the chain', () => {
    const cinemaDetail = makeDetail({ cinemaId: CINEMA_ID });
    const values = priceListDefaults(cinemaDetail);
    expect(values.scope).toBe('cinema');
    const patch = diffPriceList(cinemaDetail, { ...values, scope: 'chain', cinemaId: '' });
    expect(patch.cinemaId).toBeNull();
  });
});
