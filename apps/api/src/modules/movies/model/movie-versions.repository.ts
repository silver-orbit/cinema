import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { MovieVersion } from './movie-versions.model';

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
}
