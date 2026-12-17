import type { Db } from '@repo/backend/database';
import type { CatalogFilm, CatalogFilms, CatalogFormat } from '@/modules/showtimes';

type FilmRow = CatalogFilm['movie'] &
  Omit<CatalogFilm['version'], 'id'> & { movieId: string; versionId: string };

/** The same visibility as public prices: an active version of a published movie. */
export class CatalogFilmsReader implements CatalogFilms {
  publicVersionIds(db: Db, { dimension, experience }: CatalogFormat) {
    const query = db('movie_versions as v')
      .join('movies as m', 'm.id', 'v.movie_id')
      .where({ 'v.status': 'active', 'm.status': 'published' })
      .select('v.id');
    if (dimension) query.where('v.dimension', dimension);
    if (experience) query.where('v.experience', experience);
    return query;
  }

  async films(db: Db, versionIds: readonly string[]) {
    const result = new Map<string, CatalogFilm>();
    if (!versionIds.length) return result;
    const rows = await db('movie_versions as v')
      .join('movies as m', 'm.id', 'v.movie_id')
      .whereIn('v.id', versionIds)
      .select<FilmRow[]>(
        'v.id as versionId',
        'm.id as movieId',
        'm.title',
        'm.slug',
        'm.poster_url as posterUrl',
        'm.age_rating as ageRating',
        'm.duration_minutes as durationMinutes',
        'v.dimension',
        'v.experience',
        'v.audio_language_code as audioLanguageCode',
        'v.subtitle_language_code as subtitleLanguageCode',
      );
    for (const row of rows)
      result.set(row.versionId, {
        movie: {
          id: row.movieId,
          title: row.title,
          slug: row.slug,
          posterUrl: row.posterUrl,
          ageRating: row.ageRating,
          durationMinutes: row.durationMinutes,
        },
        version: {
          id: row.versionId,
          dimension: row.dimension,
          experience: row.experience,
          audioLanguageCode: row.audioLanguageCode,
          subtitleLanguageCode: row.subtitleLanguageCode,
        },
      });
    return result;
  }
}
