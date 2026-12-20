import { LOCK_MODES, type LockMode } from '@/common/lock-mode';
import { toOffset, toOrderBy } from '@/common/requests';
import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import type {
  ListMoviesParams,
  Movie,
  MovieChanges,
  MovieEditableField,
  MovieSortField,
  MovieStatus,
  NewMovie,
} from './movies.model';

const columns = [
  'id',
  'tmdb_id as tmdbId',
  'title',
  'slug',
  'original_title as originalTitle',
  'synopsis',
  'duration_minutes as durationMinutes',
  'release_date as releaseDate',
  'age_rating as ageRating',
  'poster_url as posterUrl',
  'backdrop_url as backdropUrl',
  'trailer_url as trailerUrl',
  'genres',
  'director_names as directorNames',
  'cast_names as castNames',
  'is_featured as isFeatured',
  'status',
  'created_at as createdAt',
  'updated_at as updatedAt',
];

/** The only columns a request can reach. */
const EDITABLE_COLUMNS: Record<MovieEditableField, string> = {
  tmdbId: 'tmdb_id',
  title: 'title',
  slug: 'slug',
  originalTitle: 'original_title',
  synopsis: 'synopsis',
  durationMinutes: 'duration_minutes',
  releaseDate: 'release_date',
  ageRating: 'age_rating',
  posterUrl: 'poster_url',
  backdropUrl: 'backdrop_url',
  trailerUrl: 'trailer_url',
  genres: 'genres',
  directorNames: 'director_names',
  castNames: 'cast_names',
  isFeatured: 'is_featured',
};

const SORT_COLUMNS: Record<MovieSortField, string> = {
  createdAt: 'created_at',
  title: 'title',
  releaseDate: 'release_date',
};

export class MoviesRepository<T extends Db = Db> {
  constructor(private readonly db: T) {}

  with(trx: Knex.Transaction) {
    return new MoviesRepository(trx);
  }

  private byId(id: string) {
    return this.db('movies').where({ id }).first<Movie | undefined>(columns);
  }

  async findById(id: string) {
    return this.byId(id);
  }

  async lockById(
    this: MoviesRepository<Knex.Transaction>,
    id: string,
    mode: LockMode = LOCK_MODES.UPDATE,
  ) {
    const query = this.byId(id);
    return mode === LOCK_MODES.SHARE ? query.forShare() : query.forUpdate();
  }

  async list(query: ListMoviesParams): Promise<Page<Movie>> {
    const filtered = this.db('movies');
    if (query.q) {
      const pattern = `%${escapeLike(query.q)}%`;
      filtered.where((w) =>
        w
          .whereILike('title', pattern)
          .orWhereILike('original_title', pattern)
          .orWhereILike('slug', pattern),
      );
    }
    if (query.status) filtered.where('status', query.status);
    // `@>` lets the GIN index on genres serve the filter.
    if (query.genre) filtered.whereRaw('genres @> ARRAY[?]::text[]', [query.genre]);
    const { limit, offset } = toOffset(query);

    const [items, total] = await Promise.all([
      filtered
        .clone()
        .select<Movie[]>(columns)
        // Undated drafts go last either way; `id` keeps paging stable.
        .orderBy([
          ...toOrderBy(query.sort, SORT_COLUMNS).map((o) => ({ ...o, nulls: 'last' as const })),
          { column: 'id', order: 'asc' },
        ])
        .limit(limit)
        .offset(offset),
      filtered.clone().count<{ count: string }>({ count: '*' }).first(),
    ]);
    return { items, page: query.page, limit: query.limit, total: Number(total?.count ?? 0) };
  }

  /** Always a draft. */
  async create(this: MoviesRepository<Knex.Transaction>, movie: NewMovie): Promise<Movie> {
    const [row] = await this.db('movies').insert(toColumns(movie)).returning<Movie[]>(columns);
    return row!;
  }

  async update(
    this: MoviesRepository<Knex.Transaction>,
    id: string,
    changes: MovieChanges,
  ): Promise<Movie> {
    const [row] = await this.db('movies')
      .where({ id })
      .update({ ...toColumns(changes), updated_at: this.db.fn.now() })
      .returning<Movie[]>(columns);
    return row!;
  }

  /** Status moves only through publish and archive, never through `update`. */
  async updateStatus(
    this: MoviesRepository<Knex.Transaction>,
    id: string,
    status: MovieStatus,
  ): Promise<Movie> {
    const [row] = await this.db('movies')
      .where({ id })
      .update({ status, updated_at: this.db.fn.now() })
      .returning<Movie[]>(columns);
    return row!;
  }

  async delete(this: MoviesRepository<Knex.Transaction>, id: string): Promise<void> {
    await this.db('movies').where({ id }).delete();
  }
}

function toColumns(fields: MovieChanges): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const [field, column] of Object.entries(EDITABLE_COLUMNS)) {
    const value = fields[field as MovieEditableField];
    if (value !== undefined) row[column] = value;
  }
  return row;
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}
