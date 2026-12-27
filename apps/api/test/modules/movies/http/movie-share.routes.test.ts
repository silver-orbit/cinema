import { createApp } from '@/app';
import { createAppModule } from '@/app.module';
import { ConfigService, DB_SCHEMA, SERVICE_NAME } from '@/config';
import type { CatalogMovieDetail } from '@/modules/movies/model/catalog-movies.model';
import type { CatalogMoviesRepository } from '@/modules/movies/model/catalog-movies.repository';
import type { MovieStatus } from '@/modules/movies/model/movies.model';
import { CatalogMoviesService } from '@/modules/movies/services/catalog-movies.service';
import { createLogger, type RateLimitStore } from '@repo/backend';
import { createDb } from '@repo/backend/database';
import { createRedis } from '@repo/backend/redis';
import { serve, testEnv } from '@test/support/helpers';
import { beforeAll, describe, expect, it } from 'vitest';

type StoredMovie = CatalogMovieDetail & { status: MovieStatus };

const SEEDED_MOVIES: readonly StoredMovie[] = [
  {
    id: '0195f1b2-0000-7000-8000-000000000001',
    slug: 'dune-part-two',
    title: 'Dune: Hành Tinh Cát - Phần Hai',
    originalTitle: 'Dune: Part Two',
    synopsis: 'Paul Atreides hợp lực cùng Chani và người Fremen trên hành tinh Arrakis.',
    posterUrl: 'https://image.tmdb.org/t/p/w500/dune-part-two.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w1280/dune-backdrop.jpg',
    trailerUrl: 'https://www.youtube.com/watch?v=Way9Dexny3w',
    ageRating: 'T16',
    durationMinutes: 166,
    releaseDate: '2024-03-01',
    genres: ['Sci-Fi', 'Adventure'],
    directorNames: ['Denis Villeneuve'],
    castNames: ['Timothée Chalamet', 'Zendaya'],
    isFeatured: true,
    status: 'published',
  },
  {
    id: '0195f1b2-0000-7000-8000-000000000002',
    slug: 'secret-draft-movie',
    title: 'Bản Nháp Bí Mật Không Được Lộ',
    originalTitle: null,
    synopsis: 'Nội dung nháp tuyệt mật chưa công bố.',
    posterUrl: 'https://image.tmdb.org/t/p/w500/draft.jpg',
    backdropUrl: null,
    trailerUrl: null,
    ageRating: 'T13',
    durationMinutes: 110,
    releaseDate: '2026-12-30',
    genres: ['Drama'],
    directorNames: [],
    castNames: [],
    isFeatured: false,
    status: 'draft',
  },
  {
    id: '0195f1b2-0000-7000-8000-000000000003',
    slug: 'archived-hidden-movie',
    title: 'Phim Đã Lưu Trữ Không Được Lộ',
    originalTitle: null,
    synopsis: 'Nội dung phim đã ngừng công bố và lưu trữ.',
    posterUrl: 'https://image.tmdb.org/t/p/w500/archived.jpg',
    backdropUrl: null,
    trailerUrl: null,
    ageRating: 'P',
    durationMinutes: 98,
    releaseDate: '2023-05-01',
    genres: ['Family'],
    directorNames: [],
    castNames: [],
    isFeatured: false,
    status: 'archived',
  },
];

function fakeCatalogRepository(records: readonly StoredMovie[]): CatalogMoviesRepository {
  const repo: Pick<CatalogMoviesRepository, 'findBySlug' | 'activeFormats'> = {
    async findBySlug(slug: string) {
      const found = records.find((movie) => movie.slug === slug && movie.status === 'published');
      if (!found) return undefined;
      const { status: _status, ...publicDetail } = found;
      return publicDetail;
    },
    async activeFormats() {
      return [];
    },
  };
  return repo as CatalogMoviesRepository;
}

function buildShareTestApp({
  repository = fakeCatalogRepository(SEEDED_MOVIES),
  rateLimitStore,
}: { repository?: CatalogMoviesRepository; rateLimitStore?: RateLimitStore } = {}) {
  const env = testEnv({
    WEB_URL: 'https://web.cinema.example/',
  });
  const logger = createLogger(env, SERVICE_NAME);
  const config = new ConfigService(env);
  const appModule = createAppModule(
    config,
    createDb(DB_SCHEMA, env),
    createRedis(env, logger),
    logger,
    rateLimitStore,
  );
  const catalogMovies = new CatalogMoviesService(
    repository,
    () => new Date('2026-12-27T00:00:00.000Z'),
  );

  return createApp(config, logger, {
    ...appModule,
    catalogMovies,
  });
}

describe('GET /share/movies/:slug', () => {
  let origin: string;

  beforeAll(async () => {
    origin = await serve(buildShareTestApp());
  });

  it('returns 200 text/html with Open Graph metadata, Cache-Control and poster-scoped CSP', async () => {
    const res = await fetch(`${origin}/share/movies/dune-part-two`);
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/html\b.*charset=utf-8/i);
    expect(res.headers.get('cache-control')).toBe('public, max-age=300');

    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'none'");
    expect(csp).toContain("img-src 'self' data: https://image.tmdb.org");

    expect(html).toContain('<html lang="vi">');
    expect(html).toContain('Dune: Hành Tinh Cát - Phần Hai');
    expect(html).toContain(
      'Paul Atreides hợp lực cùng Chani và người Fremen trên hành tinh Arrakis.',
    );
    expect(html).toContain(
      'rel="canonical" href="https://web.cinema.example/share/movies/dune-part-two"',
    );
    expect(html).toContain(
      'property="og:url" content="https://web.cinema.example/share/movies/dune-part-two"',
    );
    expect(html).not.toContain(origin);
    expect(html).toContain(
      'property="og:image" content="https://image.tmdb.org/t/p/w500/dune-part-two.jpg"',
    );
    expect(html).toContain(
      '<a class="cta-button" href="https://web.cinema.example/movies/dune-part-two">Đặt vé</a>',
    );
  });

  it('keeps default Helmet CSP on non-share routes', async () => {
    const res = await fetch(`${origin}/health`);
    const csp = res.headers.get('content-security-policy') ?? '';

    expect(res.status).toBe(200);
    expect(csp).toContain("img-src 'self' data:");
    expect(csp).not.toContain('https://image.tmdb.org');
  });

  it.each([
    ['draft movie', 'secret-draft-movie'],
    ['archived movie', 'archived-hidden-movie'],
    ['unknown slug', 'non-existent-movie'],
    ['malformed uppercase slug', 'Dune-Part-Two'],
    ['reserved suggestions slug', 'suggestions'],
    ['broken percent-encoding', '%E0%A4%A'],
  ])('returns 404 HTML without leaking movie info for %s (%s)', async (_caseLabel, slug) => {
    const res = await fetch(`${origin}/share/movies/${slug}`);
    const html = await res.text();

    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toMatch(/^text\/html\b.*charset=utf-8/i);
    expect(res.headers.get('cache-control')).toBe('no-store');

    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("img-src 'self' data:");
    expect(csp).not.toContain('https://image.tmdb.org');

    expect(html).toContain('Không tìm thấy phim');
    expect(html).toContain('href="https://web.cinema.example/movies"');
    expect(html).not.toContain('Bản Nháp Bí Mật Không Được Lộ');
    expect(html).not.toContain('Nội dung nháp tuyệt mật chưa công bố.');
    expect(html).not.toContain('Phim Đã Lưu Trữ Không Được Lộ');
    expect(html).not.toContain('Nội dung phim đã ngừng công bố và lưu trữ.');
  });
});

describe('GET /share/movies/:slug errors', () => {
  it('returns a 429 HTML page with Retry-After once the limit is exceeded', async () => {
    const exhausted: RateLimitStore = () => ({
      store: {
        increment: async () => ({ totalHits: 1_000_000, resetTime: new Date() }),
        decrement: async () => undefined,
        resetKey: async () => undefined,
      },
      onError: () => undefined,
    });
    const origin = await serve(buildShareTestApp({ rateLimitStore: exhausted }));

    const res = await fetch(`${origin}/share/movies/dune-part-two`);

    expect(res.status).toBe(429);
    expect(res.headers.get('content-type')).toMatch(/^text\/html\b/);
    expect(res.headers.get('retry-after')).toBe('60');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('hides the details of an unexpected error in a 500 HTML page', async () => {
    const failing = {
      findBySlug: () => Promise.reject(new Error('secret database detail')),
    } as unknown as CatalogMoviesRepository;
    const origin = await serve(buildShareTestApp({ repository: failing }));

    const res = await fetch(`${origin}/share/movies/dune-part-two`);

    expect(res.status).toBe(500);
    expect(res.headers.get('content-type')).toMatch(/^text\/html\b/);
    expect(await res.text()).not.toContain('secret database detail');
  });
});
