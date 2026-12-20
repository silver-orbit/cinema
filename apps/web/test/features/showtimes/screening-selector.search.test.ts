import { describe, expect, it } from 'vitest';
import {
  businessToday,
  dayTabs,
  parseScreeningParams,
  serializeScreeningParams,
} from '@/features/showtimes/screening-selector/screening-selector.search';
import { toListCatalogShowtimesParams } from '@/features/showtimes/screening-selector/screening-selector.query';

const TABS = dayTabs('2026-06-15', 7); // 2026-06-15 .. 2026-06-21
const CINEMA_ID = '22222222-2222-2222-2222-222222222222';

describe('businessToday', () => {
  it('before 05:00 Vietnam belongs to the previous business day', () => {
    // 2026-06-15 04:59 VN = 2026-06-14T21:59Z
    expect(businessToday(new Date('2026-06-14T21:59:00Z'))).toBe('2026-06-14');
    // 2026-06-15 05:00 VN = 2026-06-14T22:00Z
    expect(businessToday(new Date('2026-06-14T22:00:00Z'))).toBe('2026-06-15');
  });
});

describe('dayTabs', () => {
  it('returns consecutive dates across a month boundary', () => {
    expect(dayTabs('2026-12-30', 4)).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
  });
});

describe('parseScreeningParams', () => {
  it('keeps a date inside the tabs and drops values outside', () => {
    expect(parseScreeningParams(new URLSearchParams('date=2026-06-16'), TABS).date).toBe(
      '2026-06-16',
    );
    expect(parseScreeningParams(new URLSearchParams('date=2026-07-16'), TABS).date).toBeUndefined();
    expect(parseScreeningParams(new URLSearchParams('date=abc'), TABS).date).toBeUndefined();
  });

  it('validates cinema uuid, dimension and experience', () => {
    const parsed = parseScreeningParams(
      new URLSearchParams(`cinema=${CINEMA_ID}&dimension=3D&experience=IMAX`),
      TABS,
    );
    expect(parsed).toEqual({
      date: undefined,
      cinema: CINEMA_ID,
      dimension: '3D',
      experience: 'IMAX',
    });
    const bad = parseScreeningParams(
      new URLSearchParams('cinema=nope&dimension=4D&experience=DOLBY'),
      TABS,
    );
    expect(bad).toEqual({
      date: undefined,
      cinema: undefined,
      dimension: undefined,
      experience: undefined,
    });
  });

  it('ignores the cinema param when the selector is bound to a cinema', () => {
    const parsed = parseScreeningParams(new URLSearchParams(`cinema=${CINEMA_ID}`), TABS, {
      cinemaFilter: false,
    });
    expect(parsed.cinema).toBeUndefined();
  });
});

describe('serializeScreeningParams', () => {
  it('preserves unrelated params and removes empty keys', () => {
    const base = new URLSearchParams('q=batman&cinema=old');
    const params = serializeScreeningParams({ date: '2026-06-16', dimension: '2D' }, base);
    expect(params.get('q')).toBe('batman');
    expect(params.get('date')).toBe('2026-06-16');
    expect(params.get('dimension')).toBe('2D');
    expect(params.get('cinema')).toBeNull();
    expect(params.get('experience')).toBeNull();
  });
});

describe('time preset', () => {
  it('parses a valid preset and drops invalid values', () => {
    expect(
      parseScreeningParams(new URLSearchParams('time=late'), TABS, { timeFilter: true }).time,
    ).toBe('late');
    expect(
      parseScreeningParams(new URLSearchParams('time=noon'), TABS, { timeFilter: true }).time,
    ).toBeUndefined();
    expect(
      parseScreeningParams(new URLSearchParams('time='), TABS, { timeFilter: true }).time,
    ).toBeUndefined();
  });

  it('ignores the time param when the selector has no time filter', () => {
    expect(parseScreeningParams(new URLSearchParams('time=late'), TABS).time).toBeUndefined();
    expect(
      parseScreeningParams(new URLSearchParams('time=late'), TABS, { cinemaFilter: true }).time,
    ).toBeUndefined();
  });

  it('serializes and clears the time param', () => {
    const params = serializeScreeningParams({ time: 'morning' });
    expect(params.get('time')).toBe('morning');
    expect(serializeScreeningParams({}, params).get('time')).toBeNull();
  });
});

describe('toListCatalogShowtimesParams', () => {
  it('maps presets to timeFrom/timeTo, late crossing midnight', () => {
    expect(toListCatalogShowtimesParams({}, { time: 'morning' })).toMatchObject({
      timeFrom: '05:00',
      timeTo: '12:00',
    });
    expect(toListCatalogShowtimesParams({}, { time: 'afternoon' })).toMatchObject({
      timeFrom: '12:00',
      timeTo: '17:00',
    });
    expect(toListCatalogShowtimesParams({}, { time: 'evening' })).toMatchObject({
      timeFrom: '17:00',
      timeTo: '22:00',
    });
    expect(toListCatalogShowtimesParams({}, { time: 'late' })).toMatchObject({
      timeFrom: '22:00',
      timeTo: '05:00',
    });
    expect(toListCatalogShowtimesParams({}, {}).timeFrom).toBeUndefined();
  });

  it('sends the cinema filter in movie and chain-wide contexts, never over a bound cinema', () => {
    expect(toListCatalogShowtimesParams({ movieId: 'm-1' }, { cinema: CINEMA_ID }).cinemaId).toBe(
      CINEMA_ID,
    );
    expect(toListCatalogShowtimesParams({}, { cinema: CINEMA_ID }).cinemaId).toBe(CINEMA_ID);
    expect(toListCatalogShowtimesParams({ cinemaId: 'c-x' }, { cinema: CINEMA_ID }).cinemaId).toBe(
      'c-x',
    );
    expect(toListCatalogShowtimesParams({}, {}).cinemaId).toBeUndefined();
  });
});
