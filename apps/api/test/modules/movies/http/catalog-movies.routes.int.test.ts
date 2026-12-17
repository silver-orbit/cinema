import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { useTestDb } from '@test/support/database';
import { createTestApp } from '@test/support/helpers';

const { db } = useTestDb();
const app = createTestApp({ db });

type Card = { id: string; slug: string; status: string; isFeatured: boolean } & Record<
  string,
  unknown
>;
type PageBody = { data: Card[]; meta: { page: number; limit: number; total: number } };
type ErrorBody = { code: string };

const PAST = '2000-01-01';
const FUTURE = '2099-01-01';

async function movie(slug: string, fields: Record<string, unknown> = {}) {
  const id = randomUUID();
  await db('movies').insert({
    id,
    title: slug,
    slug,
    status: 'published',
    duration_minutes: 120,
    release_date: PAST,
    age_rating: 'T13',
    poster_url: `https://img.example/${slug}.jpg`,
    ...fields,
  });
  return id;
}

const list = (query = '') => request(app).get(`/api/v1/catalog/movies?${query}`);
const suggest = (query: string) => request(app).get(`/api/v1/catalog/movies/suggestions?${query}`);
const detail = (slug: string) => request(app).get(`/api/v1/catalog/movies/${slug}`);
const slugs = (body: PageBody) => body.data.map((m) => m.slug);

describe('GET /catalog/movies', () => {
  it('lists only published movies without signing in and leaves internal fields out', async () => {
    await movie('shown');
    await movie('draft', { status: 'draft' });
    await movie('archived', { status: 'archived' });

    const res = await list().expect(200);
    const body = res.body as PageBody;
    expect(slugs(body)).toEqual(['shown']);
    expect(body.meta.total).toBe(1);
    expect(Object.keys(body.data[0]!).sort()).toEqual(
      [
        'id',
        'slug',
        'title',
        'synopsis',
        'posterUrl',
        'backdropUrl',
        'ageRating',
        'durationMinutes',
        'releaseDate',
        'genres',
        'isFeatured',
        'status',
      ].sort(),
    );
    expect(body.data[0]!.status).toBe('now_showing');
  });

  it('splits now showing and coming soon by release date, with or without screenings', async () => {
    await movie('old', { release_date: '2001-01-01' });
    await movie('older', { release_date: PAST });
    await movie('later', { release_date: '2099-06-01' });
    await movie('soon', { release_date: FUTURE });

    const now = (await list('status=now_showing').expect(200)).body as PageBody;
    expect(slugs(now)).toEqual(['old', 'older']);
    expect(now.data.every((m) => m.status === 'now_showing')).toBe(true);

    const soon = (await list('status=coming_soon').expect(200)).body as PageBody;
    expect(slugs(soon)).toEqual(['soon', 'later']);
    expect(soon.data.every((m) => m.status === 'coming_soon')).toBe(true);

    const all = (await list('sort=title:asc').expect(200)).body as PageBody;
    expect(slugs(all)).toEqual(['later', 'old', 'older', 'soon']);
  });

  it('filters featured movies for the carousel', async () => {
    await movie('featured', { is_featured: true });
    await movie('plain');

    expect(slugs((await list('isFeatured=true').expect(200)).body as PageBody)).toEqual([
      'featured',
    ]);
    expect(slugs((await list('isFeatured=false').expect(200)).body as PageBody)).toEqual(['plain']);
  });

  it('filters by genre and search before paging', async () => {
    await movie('a-action', {
      title: 'Alpha 100%',
      genres: ['Action'],
      release_date: '2003-01-01',
    });
    await movie('b-action', {
      title: 'Beta',
      genres: ['Drama', 'Action'],
      release_date: '2002-01-01',
    });
    await movie('c-drama', { title: 'Gamma', genres: ['Drama'] });
    await movie('d-hidden', { title: 'Delta', genres: ['Action'], status: 'draft' });

    const page2 = (await list('genre=Action&limit=1&page=2').expect(200)).body as PageBody;
    expect(slugs(page2)).toEqual(['b-action']);
    expect(page2.meta).toMatchObject({ page: 2, limit: 1, total: 2 });

    expect(slugs((await list('q=100%25').expect(200)).body as PageBody)).toEqual(['a-action']);
    expect(slugs((await list('q=%25').expect(200)).body as PageBody)).toEqual(['a-action']);
    expect((await list('q=%20%20').expect(200)).body.meta.total).toBe(3);
  });

  it.each([
    'status=published',
    'isFeatured=yes',
    'genre=Unknown',
    'sort=createdAt:desc',
    'limit=101',
    'page=0',
  ])('rejects %s with 400', async (query) => {
    const res = await list(query).expect(400);
    expect((res.body as ErrorBody).code).toBe('VALIDATION');
  });
});

describe('GET /catalog/movies/suggestions', () => {
  it('puts title prefixes first and keeps hidden movies out', async () => {
    await movie('the-batman', { title: 'The Batman', release_date: '2022-03-04' });
    await movie('batman-begins', { title: 'Batman Begins', release_date: '2005-06-15' });
    await movie('batman-draft', { title: 'Batman Draft', status: 'draft' });

    const res = await suggest('q=bat').expect(200);
    expect(res.body.data).toEqual([
      {
        id: expect.any(String),
        slug: 'batman-begins',
        title: 'Batman Begins',
        posterUrl: 'https://img.example/batman-begins.jpg',
      },
      expect.objectContaining({ slug: 'the-batman' }),
    ]);
    expect((await suggest('q=bat&limit=1').expect(200)).body.data).toHaveLength(1);
  });

  it('returns an empty list for a blank query or no match', async () => {
    await movie('dune');
    expect((await suggest('q=').expect(200)).body.data).toEqual([]);
    expect((await suggest('q=zzz').expect(200)).body.data).toEqual([]);
  });

  it('is not read as a slug and validates its own query', async () => {
    await movie('suggestions');
    expect((await suggest('').expect(400)).body.code).toBe('VALIDATION');
    await suggest('q=a&limit=11').expect(400);
  });
});

describe('GET /catalog/movies/:slug', () => {
  it('shows a coming-soon movie without screenings, with credits and active formats', async () => {
    const id = await movie('soon', {
      release_date: FUTURE,
      director_names: ['Denis Villeneuve'],
      cast_names: ['Timothée Chalamet', 'Zendaya'],
      genres: ['Sci-Fi'],
      trailer_url: 'https://video.example/soon',
    });
    const active = randomUUID();
    await db('movie_versions').insert([
      {
        id: active,
        movie_id: id,
        dimension: '2D',
        experience: 'STANDARD',
        audio_language_code: 'en',
        subtitle_language_code: 'vi',
      },
      {
        movie_id: id,
        dimension: '3D',
        experience: 'IMAX',
        audio_language_code: 'en',
        status: 'inactive',
      },
    ]);

    const res = await detail('soon').expect(200);
    expect(res.body.data).toMatchObject({
      id,
      slug: 'soon',
      status: 'coming_soon',
      releaseDate: FUTURE,
      directorNames: ['Denis Villeneuve'],
      castNames: ['Timothée Chalamet', 'Zendaya'],
      genres: ['Sci-Fi'],
      trailerUrl: 'https://video.example/soon',
      formats: [
        {
          id: active,
          dimension: '2D',
          experience: 'STANDARD',
          audioLanguageCode: 'en',
          subtitleLanguageCode: 'vi',
        },
      ],
    });
    expect(res.body.data).not.toHaveProperty('createdAt');
    expect(res.body.data).not.toHaveProperty('tmdbId');
  });

  it('answers draft, archived and unknown slugs with the same 404', async () => {
    await movie('draft', { status: 'draft' });
    await movie('archived', { status: 'archived' });

    for (const slug of ['draft', 'archived', 'missing', 'NOT%20A%20SLUG', 'avatar%00']) {
      const res = await detail(slug).expect(404);
      expect((res.body as ErrorBody).code).toBe('MOVIE.NOT_FOUND');
    }
  });
});
