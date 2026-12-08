import { describe, expect, it } from 'vitest';
import { isNavItemActive } from '@/layouts/nav-items';

const location = (pathname: string, search = '') => ({ pathname, search });

describe('isNavItemActive', () => {
  it('returns true when pathname and search match exactly', () => {
    expect(
      isNavItemActive(location('/movies', '?status=now-showing'), '/movies?status=now-showing'),
    ).toBe(true);
  });

  it('returns false when the search differs', () => {
    expect(
      isNavItemActive(location('/movies', '?status=coming-soon'), '/movies?status=now-showing'),
    ).toBe(false);
    expect(isNavItemActive(location('/movies'), '/movies?status=now-showing')).toBe(false);
  });

  it('returns false when the pathname differs', () => {
    expect(
      isNavItemActive(location('/cinemas', '?status=now-showing'), '/movies?status=now-showing'),
    ).toBe(false);
  });

  it('requires an empty search when the target has no query', () => {
    expect(isNavItemActive(location('/movies'), '/movies')).toBe(true);
    expect(isNavItemActive(location('/movies', '?q=a'), '/movies')).toBe(false);
  });
});
