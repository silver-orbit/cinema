import { describe, expect, it } from 'vitest';
import { isNavItemActive } from '@/layouts/nav-items';

const location = (pathname: string, search = '') => ({ pathname, search });

describe('isNavItemActive', () => {
  it('returns true when pathname and search match exactly', () => {
    expect(
      isNavItemActive(location('/movies', '?status=now_showing'), '/movies?status=now_showing'),
    ).toBe(true);
  });

  it('returns false when the search differs', () => {
    expect(
      isNavItemActive(location('/movies', '?status=coming_soon'), '/movies?status=now_showing'),
    ).toBe(false);
    expect(isNavItemActive(location('/movies'), '/movies?status=now_showing')).toBe(false);
  });

  it('returns false when the pathname differs', () => {
    expect(
      isNavItemActive(location('/cinemas', '?status=now_showing'), '/movies?status=now_showing'),
    ).toBe(false);
  });

  it('requires an empty search when the target has no query', () => {
    expect(isNavItemActive(location('/movies'), '/movies')).toBe(true);
    expect(isNavItemActive(location('/movies', '?q=a'), '/movies')).toBe(false);
  });
});
