import { LOCK_MODES, type LockMode } from '@/common/lock-mode';
import { toOffset } from '@/common/requests';
import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import type {
  ListMovieVersionsParams,
  MovieVersion,
  MovieVersionChanges,
  MovieVersionEditableField,
  NewMovieVersion,
} from './movie-versions.model';

const columns = [
  'id',
  'movie_id as movieId',
  'dimension',
  'experience',
  'audio_language_code as audioLanguageCode',
  'subtitle_language_code as subtitleLanguageCode',
  'status',
  'created_at as createdAt',
  'updated_at as updatedAt',
];

/** The only columns a request can reach. */
const EDITABLE_COLUMNS: Record<MovieVersionEditableField, string> = {
  dimension: 'dimension',
  experience: 'experience',
  audioLanguageCode: 'audio_language_code',
  subtitleLanguageCode: 'subtitle_language_code',
  status: 'status',
};

export class MovieVersionsRepository<T extends Db = Db> {
  constructor(private readonly db: T) {}

  with(trx: Knex.Transaction) {
    return new MovieVersionsRepository(trx);
  }

  private byId(id: string) {
    return this.db('movie_versions').where({ id }).first<MovieVersion | undefined>(columns);
  }

  async findById(id: string) {
    return this.byId(id);
  }

  async lockById(
    this: MovieVersionsRepository<Knex.Transaction>,
    id: string,
    mode: LockMode = LOCK_MODES.UPDATE,
  ) {
    const query = this.byId(id);
    return mode === LOCK_MODES.SHARE ? query.forShare() : query.forUpdate();
  }

  /** Oldest first, so the order a screening form shows stays put as versions are added. */
  async listByMovie(movieId: string, query: ListMovieVersionsParams): Promise<Page<MovieVersion>> {
    const filtered = this.db('movie_versions').where('movie_id', movieId);
    if (query.status) filtered.where('status', query.status);
    if (query.dimension) filtered.where('dimension', query.dimension);
    if (query.experience) filtered.where('experience', query.experience);
    const { limit, offset } = toOffset(query);

    const [items, total] = await Promise.all([
      filtered
        .clone()
        .select<MovieVersion[]>(columns)
        .orderBy([
          { column: 'created_at', order: 'asc' },
          { column: 'id', order: 'asc' },
        ])
        .limit(limit)
        .offset(offset),
      filtered.clone().count<{ count: string }>({ count: '*' }).first(),
    ]);
    return { items, page: query.page, limit: query.limit, total: Number(total?.count ?? 0) };
  }

  async countActive(movieId: string): Promise<number> {
    const row = await this.db('movie_versions')
      .where({ movie_id: movieId, status: 'active' })
      .count<{ count: string }>({ count: '*' })
      .first();
    return Number(row?.count ?? 0);
  }

  async create(
    this: MovieVersionsRepository<Knex.Transaction>,
    movieId: string,
    version: NewMovieVersion,
  ): Promise<MovieVersion> {
    const [row] = await this.db('movie_versions')
      .insert({ ...toColumns(version), movie_id: movieId })
      .returning<MovieVersion[]>(columns);
    return row!;
  }

  async update(
    this: MovieVersionsRepository<Knex.Transaction>,
    id: string,
    changes: MovieVersionChanges,
  ): Promise<MovieVersion> {
    const [row] = await this.db('movie_versions')
      .where({ id })
      .update({ ...toColumns(changes), updated_at: this.db.fn.now() })
      .returning<MovieVersion[]>(columns);
    return row!;
  }

  async delete(this: MovieVersionsRepository<Knex.Transaction>, id: string): Promise<void> {
    await this.db('movie_versions').where({ id }).delete();
  }
}

function toColumns(fields: MovieVersionChanges): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const [field, column] of Object.entries(EDITABLE_COLUMNS)) {
    const value = fields[field as MovieVersionEditableField];
    if (value !== undefined) row[column] = value;
  }
  return row;
}
