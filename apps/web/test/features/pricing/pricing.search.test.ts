import { describe, expect, it } from 'vitest';
import {
  parsePricingParams,
  serializePricingParams,
  toListPriceListsParams,
} from '@/features/pricing/pricing.search';

const p = (s: string) => new URLSearchParams(s);

const CID = '22222222-2222-4222-8222-222222222222';

describe('parsePricingParams', () => {
  it('defaults to no filters on page 1', () => {
    expect(parsePricingParams(p(''))).toEqual({
      scope: undefined,
      cinemaId: undefined,
      active: undefined,
      date: undefined,
      page: 1,
    });
  });

  it('parses every filter', () => {
    const q = parsePricingParams(
      p(`scope=cinema&cinemaId=${CID}&active=false&date=2026-12-25&page=3`),
    );
    expect(q).toEqual({
      scope: 'cinema',
      cinemaId: CID,
      active: false,
      date: '2026-12-25',
      page: 3,
    });
  });

  it('drops cinemaId unless scope=cinema', () => {
    expect(parsePricingParams(p(`cinemaId=${CID}`)).cinemaId).toBeUndefined();
    expect(parsePricingParams(p(`scope=chain&cinemaId=${CID}`)).cinemaId).toBeUndefined();
  });

  it('drops invalid scope, cinemaId, active, date and page', () => {
    const q = parsePricingParams(p('scope=x&cinemaId=abc&active=yes&date=2026-02-30&page=-1'));
    expect(q.scope).toBeUndefined();
    expect(q.cinemaId).toBeUndefined();
    expect(q.active).toBeUndefined();
    expect(q.date).toBeUndefined();
    expect(q.page).toBe(1);
    expect(parsePricingParams(p(`scope=cinema&cinemaId=${CID}`)).cinemaId).toBe(CID);
  });
});

describe('serializePricingParams', () => {
  it('omits defaults and round-trips the rest', () => {
    expect(serializePricingParams(parsePricingParams(p(''))).toString()).toBe('');
    const q = parsePricingParams(p(`scope=chain&active=true&date=2026-12-25&page=2`));
    const out = serializePricingParams(q);
    expect(out.get('scope')).toBe('chain');
    expect(out.get('active')).toBe('true');
    expect(out.get('date')).toBe('2026-12-25');
    expect(out.get('page')).toBe('2');
    expect(parsePricingParams(out)).toEqual(q);
  });
});

describe('toListPriceListsParams', () => {
  it('maps to the API contract', () => {
    const q = parsePricingParams(p(`scope=cinema&cinemaId=${CID}&active=true&page=2`));
    expect(toListPriceListsParams(q)).toEqual({
      page: 2,
      limit: 20,
      scope: 'cinema',
      cinemaId: CID,
      active: true,
      date: undefined,
    });
  });
});
