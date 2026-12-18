import { describe, expect, it } from 'vitest';
import {
  buildCinemaSearchParams,
  extractProvinces,
  formatCinemaAddress,
  parseCinemaListQuery,
} from '@/features/public/cinemas.query';

describe('parseCinemaListQuery', () => {
  it('returns default values for empty params', () => {
    expect(parseCinemaListQuery(new URLSearchParams())).toEqual({
      q: '',
      province: '',
      page: 1,
    });
  });

  it('trims q and province and parses positive integer page', () => {
    const params = new URLSearchParams({
      q: '  Landmark  ',
      province: '  Ho Chi Minh City ',
      page: '3',
    });

    expect(parseCinemaListQuery(params)).toEqual({
      q: 'Landmark',
      province: 'Ho Chi Minh City',
      page: 3,
    });
  });

  it('falls back to page 1 for invalid or non-positive page numbers', () => {
    for (const badPage of ['0', '-2', 'abc', '1.5', '']) {
      expect(parseCinemaListQuery(new URLSearchParams({ page: badPage })).page).toBe(1);
    }
  });
});

describe('buildCinemaSearchParams', () => {
  it('omits empty filters and default page 1', () => {
    expect(buildCinemaSearchParams({ q: '  ', province: '', page: 1 }).toString()).toBe('');
  });

  it('serializes active q, province, and page > 1', () => {
    const params = buildCinemaSearchParams({
      q: '  Vincom ',
      province: 'Hanoi',
      page: 2,
    });

    expect(params.get('q')).toBe('Vincom');
    expect(params.get('province')).toBe('Hanoi');
    expect(params.get('page')).toBe('2');
  });
});

describe('formatCinemaAddress', () => {
  it('joins non-empty address segments with commas', () => {
    expect(
      formatCinemaAddress({
        streetAddress: '720A Dien Bien Phu',
        ward: 'Ward 22, Binh Thanh',
        province: 'Ho Chi Minh City',
      }),
    ).toBe('720A Dien Bien Phu, Ward 22, Binh Thanh, Ho Chi Minh City');
  });
});

describe('extractProvinces', () => {
  it('returns sorted unique provinces and preserves an active selected province', () => {
    const result = extractProvinces(
      [{ province: 'Ho Chi Minh City' }, { province: 'Hanoi' }, { province: 'Ho Chi Minh City' }],
      'Da Nang',
    );

    expect(result).toEqual(['Da Nang', 'Hanoi', 'Ho Chi Minh City']);
  });
});
