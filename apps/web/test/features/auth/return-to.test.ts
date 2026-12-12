import { describe, expect, it } from 'vitest';
import { loginPath, safeReturnTo } from '@/features/auth/return-to';

describe('safeReturnTo', () => {
  it('keeps a same-origin absolute path', () => {
    expect(safeReturnTo('/movies?page=2')).toBe('/movies?page=2');
    expect(safeReturnTo('/')).toBe('/');
  });

  it.each([
    '//evil.com',
    '/\\evil.com',
    'https://evil.com',
    'javascript:alert(1)',
    '',
    '/\t/evil.com',
    '/a\r\nb',
    '/evilpath',
  ])('falls back to / for %j', (value) => {
    expect(safeReturnTo(value)).toBe('/');
  });

  it.each([undefined, null, 42, [' /movies ']])('falls back to / for non-string %j', (value) => {
    expect(safeReturnTo(value)).toBe('/');
  });
});

describe('loginPath', () => {
  it('encodes the returnTo parameter', () => {
    expect(loginPath('/movies?status=now-showing')).toBe(
      '/login?returnTo=%2Fmovies%3Fstatus%3Dnow-showing',
    );
  });

  it('encodes the fallback for unsafe input', () => {
    expect(loginPath('//evil.com')).toBe('/login?returnTo=%2F');
  });
});
