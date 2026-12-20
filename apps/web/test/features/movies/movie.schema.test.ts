import { describe, expect, it } from 'vitest';
import { MovieAdminStatus, type MovieAdmin } from '@/api/generated/model';
import {
  diffMovieUpdate,
  EMPTY_MOVIE_FORM_VALUES,
  extractMissingPublishFields,
  isUuid,
  movieFormSchema,
  movieToFormValues,
  parseNameList,
  slugifyTitle,
  toCreateMovieRequest,
} from '@/features/movies/movie.schema';

const sampleMovie: MovieAdmin = {
  id: '11111111-1111-4111-8111-111111111111',
  tmdbId: 157336,
  title: 'Stellar Odyssey',
  slug: 'stellar-odyssey',
  originalTitle: 'Stellar Odyssey',
  synopsis: 'Deep space rescue.',
  durationMinutes: 142,
  releaseDate: '2026-12-01',
  ageRating: 'T13',
  posterUrl: 'https://cdn.example.com/poster.jpg',
  backdropUrl: 'https://cdn.example.com/backdrop.jpg',
  trailerUrl: 'https://youtube.com/watch?v=abc',
  genres: ['Sci-Fi', 'Adventure'],
  directorNames: ['Christopher Nolan'],
  castNames: ['Matthew McConaughey', 'Anne Hathaway'],
  isFeatured: true,
  status: MovieAdminStatus.draft,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

describe('movie.schema', () => {
  it('slugifies Vietnamese and ASCII titles and avoids reserved "suggestions"', () => {
    expect(slugifyTitle('Đất Rừng Phương Nam 2026!')).toBe('dat-rung-phuong-nam-2026');
    expect(slugifyTitle('Suggestions')).toBe('suggestions-movie');
  });

  it('allows saving a draft with only title and slug', () => {
    const parsed = movieFormSchema.safeParse({
      ...EMPTY_MOVIE_FORM_VALUES,
      title: 'Minimal Draft',
      slug: 'minimal-draft',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(toCreateMovieRequest(parsed.data)).toEqual({
        title: 'Minimal Draft',
        slug: 'minimal-draft',
        genres: [],
        directorNames: [],
        castNames: [],
        isFeatured: false,
      });
    }
  });

  it('rejects reserved slug, invalid URLs, out-of-range duration and duplicate names', () => {
    const result = movieFormSchema.safeParse({
      ...EMPTY_MOVIE_FORM_VALUES,
      title: 'Bad Movie',
      slug: 'suggestions',
      durationMinutes: '999',
      releaseDate: '0000-01-01',
      posterUrl: 'ftp://example.com/p.png',
      castNames: 'Actor A, Actor A',
      tmdbId: '0',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const fields = result.error.issues.map((i) => i.path[0]);
      expect(fields).toContain('slug');
      expect(fields).toContain('durationMinutes');
      expect(fields).toContain('releaseDate');
      expect(fields).toContain('posterUrl');
      expect(fields).toContain('castNames');
      expect(fields).toContain('tmdbId');
    }
  });

  it('computes minimal PATCH diffs including clearing nullable fields', () => {
    const values = movieToFormValues(sampleMovie);
    expect(diffMovieUpdate(sampleMovie, values)).toEqual({});

    const edited = {
      ...values,
      title: 'Stellar Odyssey (IMAX)',
      synopsis: '',
      backdropUrl: '',
      tmdbId: '',
      genres: ['Sci-Fi'] as MovieAdmin['genres'],
      isFeatured: false,
    };
    expect(diffMovieUpdate(sampleMovie, edited)).toEqual({
      title: 'Stellar Odyssey (IMAX)',
      synopsis: null,
      backdropUrl: null,
      tmdbId: null,
      genres: ['Sci-Fi'],
      isFeatured: false,
    });
  });

  it('parses comma/newline separated lists and validates UUIDs', () => {
    expect(parseNameList(' Alice , Bob\nCharlie ,, ')).toEqual(['Alice', 'Bob', 'Charlie']);
    expect(isUuid('11111111-1111-4111-8111-111111111111')).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
  });

  it('extracts missing publish fields and flags missing versions', () => {
    const missing = extractMissingPublishFields([
      { field: 'durationMinutes' },
      { field: 'posterUrl' },
      { field: 'versions' },
    ]);
    expect(missing.formFields).toEqual(['durationMinutes', 'posterUrl']);
    expect(missing.missingVersions).toBe(true);
    expect(missing.labels).toEqual([
      'Duration (minutes)',
      'Poster URL',
      'At least one active movie version',
    ]);
  });
});
