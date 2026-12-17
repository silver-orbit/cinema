import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import { toOffset, toOrderBy } from '@/common/requests';
import type {
  CatalogMovieCard,
  CatalogMovieDetail,
  CatalogMovieFormat,
  CatalogMovieSortField,
  CatalogMovieSuggestion,
  ListCatalogMoviesParams,
} from './catalog-movies.model';
import { escapeLike } from './movies.repository';

const cardColumns = [
  'id',
  'slug',
  'title',
  'synopsis',
  'poster_url as posterUrl',
  'backdrop_url as backdropUrl',
  'age_rating as ageRating',
  'duration_minutes as durationMinutes',
  'release_date as releaseDate',
  'genres',
  'is_featured as isFeatured',
];

const detailColumns = [
  ...cardColumns,
  'original_title as originalTitle',
  'trailer_url as trailerUrl',
  'director_names as directorNames',
  'cast_names as castNames',
];

const SORT_COLUMNS: Record<CatalogMovieSortField, string> = {
  releaseDate: 'release_date',
  title: 'title',
};

/** Reads only what the public may see: published movies, never drafts or archived ones. */
export class CatalogMoviesRepository {
  constructor(private readonly db: Db) {}

  /** `movies_catalog_idx (status, release_date, id)` serves the status and date filters. */
  private visible(db: Db) {
    return db('movies').where('status', 'published').whereNotNull('release_date');
  }

  async list(query: ListCatalogMoviesParams, today: string): Promise<Page<CatalogMovieCard>> {
    const filtered = this.visible(this.db);
    if (query.status === 'now_showing') filtered.where('release_date', '<=', today);
    if (query.status === 'coming_soon') filtered.where('release_date', '>', today);
    if (query.isFeatured !== undefined) filtered.where('is_featured', query.isFeatured);
    // `@>` lets the GIN index on genres serve the filter.
    if (query.genre) filtered.whereRaw('genres @> ARRAY[?]::text[]', [query.genre]);
    if (query.q) {
      const pattern = `%${escapeLike(query.q)}%`;
      filtered.where((w) => w.whereILike('title', pattern).orWhereILike('original_title', pattern));
    }
    const { limit, offset } = toOffset(query);

    const [items, total] = await Promise.all([
      filtered
        .clone()
        .select<CatalogMovieCard[]>(cardColumns)
        .orderBy([...toOrderBy(query.sort, SORT_COLUMNS), { column: 'id', order: 'asc' }])
        .limit(limit)
        .offset(offset),
      filtered.clone().count<{ count: string }>({ count: '*' }).first(),
    ]);
    return { items, page: query.page, limit: query.limit, total: Number(total?.count ?? 0) };
  }

  /** Titles that start with `q` come first, then the newest releases. */
  async suggestions(q: string, limit: number): Promise<CatalogMovieSuggestion[]> {
    const escaped = escapeLike(q);
    return this.visible(this.db)
      .where((w) =>
        w.whereILike('title', `%${escaped}%`).orWhereILike('original_title', `%${escaped}%`),
      )
      .select<CatalogMovieSuggestion[]>('id', 'slug', 'title', 'poster_url as posterUrl')
      .orderByRaw('title ILIKE ? DESC, release_date DESC, id', [`${escaped}%`])
      .limit(limit);
  }

  async findBySlug(slug: string): Promise<CatalogMovieDetail | undefined> {
    return this.visible(this.db)
      .where({ slug })
      .first<CatalogMovieDetail | undefined>(detailColumns);
  }

  /** The formats a movie can be screened in, inactive versions left out. */
  async activeFormats(movieId: string): Promise<CatalogMovieFormat[]> {
    return this.db('movie_versions')
      .where({ movie_id: movieId, status: 'active' })
      .select<CatalogMovieFormat[]>(
        'id',
        'dimension',
        'experience',
        'audio_language_code as audioLanguageCode',
        'subtitle_language_code as subtitleLanguageCode',
      )
      .orderBy([
        { column: 'created_at', order: 'asc' },
        { column: 'id', order: 'asc' },
      ]);
  }
}
