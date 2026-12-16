import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { Movie } from './movies.model';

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

export class MoviesRepository {
  constructor(private readonly db: Db) {}

  private byId(id: string, db: Db) {
    return db('movies').where({ id }).first<Movie | undefined>(columns);
  }

  async findById(id: string, db: Db = this.db) {
    return this.byId(id, db);
  }

  async lockById(trx: Knex.Transaction, id: string, mode: 'share' | 'update' = 'update') {
    const query = this.byId(id, trx);
    return mode === 'share' ? query.forShare() : query.forUpdate();
  }
}
