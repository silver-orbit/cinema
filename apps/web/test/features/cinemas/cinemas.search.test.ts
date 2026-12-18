import { describe, expect, it } from 'vitest';
import { ListCinemasStatus } from '@/api/generated/model';
import {
  DEFAULT_CINEMA_SORT,
  extractAdminProvinces,
  PAGE_SIZE,
  parseCinemasParams,
  sanitizeCinemasReturnTo,
  serializeCinemasParams,
  toListCinemasParams,
} from '@/features/cinemas/cinemas.search';

describe('cinemas.search', () => {
  it('parses defaults when params are empty or invalid', () => {
    expect(parseCinemasParams(new URLSearchParams('page=0&status=unknown&sort=bogus'))).toEqual({
      q: undefined,
      status: undefined,
      province: undefined,
      page: 1,
      sort: DEFAULT_CINEMA_SORT,
    });
  });

  it('parses valid q, status, province, page and sort and serializes cleanly', () => {
    const query = parseCinemasParams(
      new URLSearchParams(
        'q=  Landmark  &status=active&province=TP.+H%E1%BB%93+Ch%C3%AD+Minh&page=2&sort=name',
      ),
    );
    expect(query).toEqual({
      q: 'Landmark',
      status: ListCinemasStatus.active,
      province: 'TP. Hồ Chí Minh',
      page: 2,
      sort: { id: 'name', desc: false },
    });

    expect(toListCinemasParams(query)).toEqual({
      page: 2,
      limit: PAGE_SIZE,
      q: 'Landmark',
      status: ListCinemasStatus.active,
      province: 'TP. Hồ Chí Minh',
      sort: ['name:asc'],
    });

    const roundTripped = parseCinemasParams(serializeCinemasParams(query));
    expect(roundTripped).toEqual(query);
  });

  it('sanitizes returnTo to paths inside /admin/cinemas only', () => {
    expect(sanitizeCinemasReturnTo('/admin/cinemas?status=draft')).toBe(
      '/admin/cinemas?status=draft',
    );
    expect(sanitizeCinemasReturnTo('/admin/cinemas')).toBe('/admin/cinemas');
    expect(sanitizeCinemasReturnTo('https://evil.example/admin/cinemas')).toBe('/admin/cinemas');
    expect(sanitizeCinemasReturnTo('/admin/movies')).toBe('/admin/cinemas');
  });

  it('extracts sorted unique provinces and preserves the selected URL province', () => {
    expect(
      extractAdminProvinces(
        [{ province: 'TP Hồ Chí Minh' }, { province: ' Hà Nội ' }, { province: 'TP Hồ Chí Minh' }],
        'Đà Nẵng',
      ),
    ).toEqual(['Đà Nẵng', 'Hà Nội', 'TP Hồ Chí Minh'].sort((a, b) => a.localeCompare(b)));
  });
});
