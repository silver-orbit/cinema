import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import { toOffset } from '@/common/requests';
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

export class MovieVersionsRepository {
  constructor(private readonly db: Db) {}

  private byId(id: string, db: Db) {
    return db('movie_versions').where({ id }).first<MovieVersion | undefined>(columns);
  }

  async findById(id: string, db: Db = this.db) {
    return this.byId(id, db);
  }

  async lockById(trx: Knex.Transaction, id: string, mode: 'share' | 'update' = 'update') {
    const query = this.byId(id, trx);
    return mode === 'share' ? query.forShare() : query.forUpdate();
  }

  /** Oldest first, so the order a screening form shows stays put as versions are added. */
  async listByMovie(
    movieId: string,
    query: ListMovieVersionsParams,
    db: Db = this.db,
  ): Promise<Page<MovieVersion>> {
    const filtered = db('movie_versions').where('movie_id', movieId);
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

  async countActive(movieId: string, db: Db = this.db): Promise<number> {
    const row = await db('movie_versions')
      .where({ movie_id: movieId, status: 'active' })
      .count<{ count: string }>({ count: '*' })
      .first();
    return Number(row?.count ?? 0);
  }

  async create(
    trx: Knex.Transaction,
    movieId: string,
    version: NewMovieVersion,
  ): Promise<MovieVersion> {
    const [row] = await trx('movie_versions')
      .insert({ ...toColumns(version), movie_id: movieId })
      .returning<MovieVersion[]>(columns);
    return row!;
  }

  async update(
    trx: Knex.Transaction,
    id: string,
    changes: MovieVersionChanges,
  ): Promise<MovieVersion> {
    const [row] = await trx('movie_versions')
      .where({ id })
      .update({ ...toColumns(changes), updated_at: trx.fn.now() })
      .returning<MovieVersion[]>(columns);
    return row!;
  }

  async delete(trx: Knex.Transaction, id: string): Promise<void> {
    await trx('movie_versions').where({ id }).delete();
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
