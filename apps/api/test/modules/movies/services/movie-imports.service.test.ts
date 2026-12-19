import { MOVIE_GENRES } from '@repo/contracts';
import { describe, expect, it, vi } from 'vitest';
import { createMovieBodySchema } from '@/modules/movies/http/movies.dto';
import type { TmdbClient, TmdbMovie } from '@/modules/movies/model/tmdb.client';
import {
  MovieImportsService,
  TMDB_GENRE_IDS,
  toDraft,
} from '@/modules/movies/services/movie-imports.service';

function tmdbMovie(overrides: Partial<TmdbMovie> = {}): TmdbMovie {
  return {
    id: 438631,
    title: 'Dune',
    original_title: 'Dune',
    overview: 'Paul Atreides travels to Arrakis.',
    runtime: 155,
    release_date: '2021-09-15',
    poster_path: '/d5NXSklXo0qyIYkgV94XAgMIckC.jpg',
    backdrop_path: '/jYEW5xZkZk2WTrdbMGAPFuBqbDc.jpg',
    genres: [
      { id: 878, name: 'Science Fiction' },
      { id: 12, name: 'Adventure' },
    ],
    credits: {
      cast: [
        { name: 'Rebecca Ferguson', order: 1 },
        { name: 'Timothée Chalamet', order: 0 },
      ],
      crew: [
        { name: 'Denis Villeneuve', job: 'Director' },
        { name: 'Hans Zimmer', job: 'Original Music Composer' },
      ],
    },
    videos: {
      results: [
        { key: 'teaser1', site: 'YouTube', type: 'Teaser', official: true },
        { key: 'fanTrailer', site: 'YouTube', type: 'Trailer', official: false },
        { key: 'n9xhJrPXop4', site: 'YouTube', type: 'Trailer', official: true },
      ],
    },
    ...overrides,
  };
}

function fakeClient(overrides: Partial<TmdbClient>): TmdbClient {
  return overrides as TmdbClient;
}

describe('toDraft', () => {
  it('fills every form field it can from a complete TMDB movie', () => {
    expect(toDraft(tmdbMovie())).toEqual({
      tmdbId: 438631,
      title: 'Dune',
      originalTitle: 'Dune',
      synopsis: 'Paul Atreides travels to Arrakis.',
      durationMinutes: 155,
      releaseDate: '2021-09-15',
      posterUrl: 'https://image.tmdb.org/t/p/w500/d5NXSklXo0qyIYkgV94XAgMIckC.jpg',
      backdropUrl: 'https://image.tmdb.org/t/p/w1280/jYEW5xZkZk2WTrdbMGAPFuBqbDc.jpg',
      trailerUrl: 'https://www.youtube.com/watch?v=n9xhJrPXop4',
      genres: ['Adventure', 'Sci-Fi'],
      unmatchedGenres: [],
      directorNames: ['Denis Villeneuve'],
      castNames: ['Timothée Chalamet', 'Rebecca Ferguson'],
    });
  });

  it('returns null or [] for missing poster, dates, runtime, credits and videos', () => {
    const draft = toDraft(
      tmdbMovie({
        original_title: null,
        overview: '   ',
        runtime: 0,
        release_date: '',
        poster_path: null,
        backdrop_path: undefined,
        genres: [],
        credits: { cast: [], crew: [] },
        videos: { results: [] },
      }),
    );

    expect(draft).toMatchObject({
      originalTitle: null,
      synopsis: null,
      durationMinutes: null,
      releaseDate: null,
      posterUrl: null,
      backdropUrl: null,
      trailerUrl: null,
      genres: [],
      unmatchedGenres: [],
      directorNames: [],
      castNames: [],
    });
  });

  it('maps genres by TMDB id, so Vietnamese names still match, and lists the rest', () => {
    const draft = toDraft(
      tmdbMovie({
        genres: [
          { id: 878, name: 'Phim Khoa Học Viễn Tưởng' },
          { id: 28, name: 'Phim Hành Động' },
          { id: 99999, name: 'Kaiju' },
        ],
      }),
    );
    expect(draft.genres).toEqual(['Action', 'Sci-Fi']);
    expect(draft.unmatchedGenres).toEqual(['Kaiju']);
  });

  it('covers every MOVIE_GENRES value with exactly one TMDB id', () => {
    expect(Object.values(TMDB_GENRE_IDS).sort()).toEqual([...MOVIE_GENRES].sort());
  });

  it('drops values the movie form would reject', () => {
    const draft = toDraft(
      tmdbMovie({
        title: 'x'.repeat(250),
        runtime: 900,
        release_date: '2021-02-30',
        poster_path: 'https://evil.example/poster.jpg',
        backdrop_path: '/../../x.jpg',
        videos: {
          results: [{ key: 'a"><script>', site: 'YouTube', type: 'Trailer', official: true }],
        },
      }),
    );

    expect(draft.title).toHaveLength(200);
    expect(draft.durationMinutes).toBeNull();
    expect(draft.releaseDate).toBeNull();
    expect(draft.posterUrl).toBeNull();
    expect(draft.backdropUrl).toBeNull();
    expect(draft.trailerUrl).toBeNull();
  });

  it('keeps the top 20 cast members in billing order without duplicates', () => {
    const cast = Array.from({ length: 30 }, (_, index) => ({
      name: index === 5 ? 'Actor 4' : `Actor ${index}`,
      order: index,
    }));
    const draft = toDraft(tmdbMovie({ credits: { cast: cast.reverse(), crew: [] } }));

    expect(draft.castNames).toHaveLength(20);
    expect(draft.castNames.slice(0, 6)).toEqual([
      'Actor 0',
      'Actor 1',
      'Actor 2',
      'Actor 3',
      'Actor 4',
      'Actor 6',
    ]);
  });

  it('produces values the create movie body accepts once a slug is added', () => {
    const draft = toDraft(tmdbMovie());
    const { unmatchedGenres: _unmatched, ...form } = draft;
    expect(createMovieBodySchema.safeParse({ ...form, slug: 'dune' }).success).toBe(true);
  });
});

describe('MovieImportsService', () => {
  it('maps search results and caps the total at the pages TMDB serves', async () => {
    const search = vi.fn().mockResolvedValue({
      page: 3,
      total_results: 25_000,
      results: [
        {
          id: 1,
          title: 'Dune',
          original_title: 'Dune',
          release_date: '1984-12-14',
          poster_path: null,
        },
        { id: 2, title: 'Dune: Part Two', release_date: '' },
      ],
    });
    const service = new MovieImportsService(fakeClient({ search }));

    const page = await service.search({ q: 'dune', page: 3, language: 'en-US' });

    expect(search).toHaveBeenCalledWith('dune', 3, 'en-US');
    expect(page).toEqual({
      page: 3,
      limit: 20,
      total: 10_000,
      items: [
        {
          tmdbId: 1,
          title: 'Dune',
          originalTitle: 'Dune',
          releaseDate: '1984-12-14',
          posterUrl: null,
        },
        {
          tmdbId: 2,
          title: 'Dune: Part Two',
          originalTitle: null,
          releaseDate: null,
          posterUrl: null,
        },
      ],
    });
  });

  it('passes the id and language through and never needs a database', async () => {
    const movie = vi.fn().mockResolvedValue(tmdbMovie());
    const service = new MovieImportsService(fakeClient({ movie }));

    await expect(service.get(438631, 'vi-VN')).resolves.toMatchObject({ tmdbId: 438631 });
    expect(movie).toHaveBeenCalledWith(438631, 'vi-VN');
  });
});
