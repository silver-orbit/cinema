import { describe, expect, it } from 'vitest';
import { CatalogMoviesRepository } from '@/modules/movies/model/catalog-movies.repository';
import { CatalogMoviesService } from '@/modules/movies/services/catalog-movies.service';
import { useTestDb } from '@test/support/database';

const { db } = useTestDb();

const at = (iso: string) =>
  new CatalogMoviesService(new CatalogMoviesRepository(db), () => new Date(iso));
const statusOf = async (service: CatalogMoviesService) =>
  (await service.list({ page: 1, limit: 20, status: 'now_showing', sort: [] })).items.map(
    (m) => m.slug,
  );

describe('CatalogMoviesService', () => {
  it('moves a movie to now showing at midnight in Vietnam, not UTC', async () => {
    await db('movies').insert({
      title: 'Premiere',
      slug: 'premiere',
      status: 'published',
      duration_minutes: 120,
      release_date: '2026-12-18',
      age_rating: 'P',
      poster_url: 'https://img.example/premiere.jpg',
    });

    // 23:59:59 on the 17th in Vietnam, already the 17th in UTC.
    const before = at('2026-12-17T16:59:59Z');
    expect(await statusOf(before)).toEqual([]);
    expect((await before.get('premiere')).today).toBe('2026-12-17');

    // 00:00 on the 18th in Vietnam, still the 17th in UTC.
    const after = at('2026-12-17T17:00:00Z');
    expect(await statusOf(after)).toEqual(['premiere']);
    expect((await after.get('premiere')).today).toBe('2026-12-18');
  });
});
