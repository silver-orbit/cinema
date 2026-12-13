import { describe, expect, it } from 'vitest';
import { formatCurrency, formatDate, formatMovieMeta, formatTime } from '@/lib/format';

// Intl puts a non-breaking space before the currency symbol.
const normalize = (value: string) => value.replace(/\u00a0/g, ' ');

describe('format', () => {
  it('formats VND', () => {
    expect(normalize(formatCurrency(95000))).toBe('95.000 ₫');
  });

  it('formats date and time in Vietnam time', () => {
    // 12:30 UTC is 19:30 in Asia/Ho_Chi_Minh.
    expect(formatDate('2026-12-20T12:30:00.000Z')).toBe('20/12/2026');
    expect(formatTime('2026-12-20T12:30:00.000Z')).toBe('19:30');
  });

  it('uses Vietnam date even when UTC is still the previous day', () => {
    expect(formatDate('2026-12-19T18:00:00.000Z')).toBe('20/12/2026');
  });

  it('formats movie duration and release year', () => {
    expect(formatMovieMeta(145, 2026)).toBe('145 min · 2026');
    expect(formatMovieMeta(92, 2025)).toBe('92 min · 2025');
  });
});
