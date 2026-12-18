import { describe, expect, it } from 'vitest';
import { EMPTY_MOVIE_FORM_VALUES } from '@/features/movies/movie.schema';
import {
  applyTmdbPrefill,
  buildTmdbPrefillPatch,
  findTmdbOverwriteFields,
  type TmdbMovieDetail,
} from '@/features/movies/tmdb-prefill';

const tmdbDetail: TmdbMovieDetail = {
  tmdbId: 438631,
  title: 'Dune',
  originalTitle: 'Dune: Part One',
  synopsis: 'Paul Atreides arrives on Arrakis.',
  durationMinutes: 155,
  releaseDate: '2021-10-22',
  ageRating: 'T13',
  posterUrl: 'https://image.tmdb.org/t/p/w500/dune.jpg',
  backdropUrl: 'https://image.tmdb.org/t/p/original/dune-bg.jpg',
  trailerUrl: 'https://youtube.com/watch?v=dune',
  genres: ['Sci-Fi', 'NotARealGenre', 'Adventure', 'Sci-Fi'],
  directorNames: ['Denis Villeneuve', 'Denis Villeneuve'],
  castNames: ['Timothée Chalamet', 'Rebecca Ferguson'],
};

describe('tmdb-prefill', () => {
  it('filters genres against MOVIE_GENRES, deduplicates names and preserves tmdbId', () => {
    const patch = buildTmdbPrefillPatch(tmdbDetail, { generateSlug: true });
    expect(patch).toEqual({
      tmdbId: '438631',
      title: 'Dune',
      slug: 'dune',
      originalTitle: 'Dune: Part One',
      synopsis: 'Paul Atreides arrives on Arrakis.',
      durationMinutes: '155',
      releaseDate: '2021-10-22',
      ageRating: 'T13',
      posterUrl: 'https://image.tmdb.org/t/p/w500/dune.jpg',
      backdropUrl: 'https://image.tmdb.org/t/p/original/dune-bg.jpg',
      trailerUrl: 'https://youtube.com/watch?v=dune',
      genres: ['Sci-Fi', 'Adventure'],
      directorNames: 'Denis Villeneuve',
      castNames: 'Timothée Chalamet, Rebecca Ferguson',
    });
  });

  it('detects only non-empty conflicting fields before overwriting', () => {
    const patch = buildTmdbPrefillPatch(tmdbDetail, { generateSlug: true });
    expect(findTmdbOverwriteFields(EMPTY_MOVIE_FORM_VALUES, patch)).toEqual([]);

    const dirty = {
      ...EMPTY_MOVIE_FORM_VALUES,
      title: 'My Draft Title',
      slug: 'my-draft-title',
      synopsis: 'Handwritten synopsis',
      genres: ['Drama'] as typeof EMPTY_MOVIE_FORM_VALUES.genres,
    };
    expect(findTmdbOverwriteFields(dirty, patch)).toEqual(['title', 'slug', 'synopsis', 'genres']);

    const merged = applyTmdbPrefill(dirty, patch);
    expect(merged.title).toBe('Dune');
    expect(merged.tmdbId).toBe('438631');
    // Original object stays untouched when user cancels.
    expect(dirty.title).toBe('My Draft Title');
  });
});
