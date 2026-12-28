import { describe, expect, it } from 'vitest';
import { setAppLanguage } from '@/i18n';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatMovieMeta,
  formatScreeningVersion,
  formatTime,
  parseReleaseYear,
} from '@/lib/format';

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
    expect(formatDateTime('2026-12-20T12:30:45.000Z')).toBe('20/12/2026 19:30:45');
  });

  it('uses Vietnam date even when UTC is still the previous day', () => {
    expect(formatDate('2026-12-19T18:00:00.000Z')).toBe('20/12/2026');
    expect(formatDateTime('2026-12-19T18:05:09.000Z')).toBe('20/12/2026 01:05:09');
  });

  it('formats movie duration and release year and handles missing parts', () => {
    expect(formatMovieMeta(145, 2026)).toBe('145 min, 2026');
    expect(formatMovieMeta(92, 2025)).toBe('92 min, 2025');
    expect(formatMovieMeta(null, 2026)).toBe('2026');
    expect(formatMovieMeta(120, null)).toBe('120 min');
    expect(formatMovieMeta(null, null)).toBe('');
  });

  it('parses the 4-digit release year from ISO date strings', () => {
    expect(parseReleaseYear('2026-06-15')).toBe(2026);
    expect(parseReleaseYear('')).toBeNull();
    expect(parseReleaseYear(null)).toBeNull();
  });

  it('formats movie metadata and screening version in Vietnamese and English', async () => {
    expect(
      formatScreeningVersion({
        dimension: '2D',
        experience: 'IMAX',
        audioLanguageCode: 'en',
        subtitleLanguageCode: 'vi',
      }),
    ).toBe('2D, IMAX, English audio, Vietnamese subtitles');

    await setAppLanguage('vi');

    expect(formatMovieMeta(145, 2026)).toBe('145 phút, 2026');
    expect(formatMovieMeta(120, null)).toBe('120 phút');
    expect(
      formatScreeningVersion({
        dimension: '2D',
        experience: 'IMAX',
        audioLanguageCode: 'en',
        subtitleLanguageCode: 'vi',
      }),
    ).toBe('2D, IMAX, Âm thanh Tiếng Anh, Phụ đề Tiếng Việt');
    expect(
      formatScreeningVersion({
        dimension: '3D',
        experience: 'Standard',
        audioLanguageCode: 'vi',
        subtitleLanguageCode: null,
      }),
    ).toBe('3D, Standard, Âm thanh Tiếng Việt');
    // Currency and dates remain in vi-VN regardless of language.
    expect(normalize(formatCurrency(95000))).toBe('95.000 ₫');
    expect(formatDate('2026-12-20T12:30:00.000Z')).toBe('20/12/2026');
  });
});
