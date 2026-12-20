import { describe, expect, it } from 'vitest';
import type { MovieVersion } from '@/api/generated/model';
import {
  diffMovieVersion,
  movieVersionFormSchema,
  sameVersionCombo,
} from '@/features/movies/movie-version.schema';

const base: MovieVersion = {
  id: 'v1',
  movieId: 'm1',
  dimension: '2D',
  experience: 'STANDARD',
  audioLanguageCode: 'en',
  subtitleLanguageCode: 'vi',
  status: 'active',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
};

const values = {
  dimension: '2D' as const,
  experience: 'STANDARD' as const,
  audioLanguageCode: 'en',
  subtitleLanguageCode: 'vi',
  status: 'active' as const,
};

describe('movieVersionFormSchema', () => {
  it('accepts a valid form', () => {
    expect(movieVersionFormSchema.safeParse(values).success).toBe(true);
  });

  it('normalizes language codes', () => {
    const r = movieVersionFormSchema.safeParse({ ...values, audioLanguageCode: ' EN ' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.audioLanguageCode).toBe('en');
  });

  it('rejects a malformed audio code', () => {
    for (const bad of ['', 'e', 'eng', 'E1', 'EN!']) {
      expect(movieVersionFormSchema.safeParse({ ...values, audioLanguageCode: bad }).success).toBe(
        false,
      );
    }
  });

  it('accepts an empty subtitle but rejects a malformed one', () => {
    expect(movieVersionFormSchema.safeParse({ ...values, subtitleLanguageCode: '' }).success).toBe(
      true,
    );
    expect(
      movieVersionFormSchema.safeParse({ ...values, subtitleLanguageCode: 'vie' }).success,
    ).toBe(false);
  });
});

describe('diffMovieVersion', () => {
  it('returns an empty patch when nothing changed', () => {
    expect(diffMovieVersion(base, values)).toEqual({});
  });

  it('sends only changed fields', () => {
    expect(diffMovieVersion(base, { ...values, experience: 'IMAX' })).toEqual({
      experience: 'IMAX',
    });
  });

  it('sends null when the subtitle is cleared and a code when added', () => {
    expect(diffMovieVersion(base, { ...values, subtitleLanguageCode: '' })).toEqual({
      subtitleLanguageCode: null,
    });
    const noSub = { ...base, subtitleLanguageCode: null };
    expect(diffMovieVersion(noSub, { ...values, subtitleLanguageCode: 'ko' })).toEqual({
      subtitleLanguageCode: 'ko',
    });
  });

  it('diffs status and normalized audio', () => {
    expect(diffMovieVersion(base, { ...values, status: 'inactive' })).toEqual({
      status: 'inactive',
    });
    expect(diffMovieVersion(base, { ...values, audioLanguageCode: ' EN ' })).toEqual({});
  });
});

describe('sameVersionCombo', () => {
  const combo = { dimension: '2D', experience: 'STANDARD', audio: 'en', subtitle: 'vi' };
  it('matches identical combos, null subtitles equal', () => {
    expect(sameVersionCombo(base, combo)).toBe(true);
    expect(
      sameVersionCombo({ ...base, subtitleLanguageCode: null }, { ...combo, subtitle: null }),
    ).toBe(true);
  });
  it('rejects any differing field', () => {
    expect(sameVersionCombo(base, { ...combo, audio: 'vi' })).toBe(false);
    expect(sameVersionCombo(base, { ...combo, subtitle: null })).toBe(false);
    expect(sameVersionCombo(base, { ...combo, dimension: '3D' })).toBe(false);
  });
});
