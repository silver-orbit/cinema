import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { diffChanges, type AuditContext, type AuditLogsService } from '@/modules/audit-logs';
import { MovieException } from '../movies.errors';
import {
  MOVIE_EDITABLE_FIELDS,
  PUBLISH_REQUIRED_FIELDS,
  type ListMoviesParams,
  type Movie,
  type MovieChanges,
  type NewMovie,
} from '../model/movies.model';
import type { MoviesRepository } from '../model/movies.repository';
import type { MovieShowtimeUsage } from './showtime-usage';

/** Names of the unique constraints created by the catalog migration. */
const UNIQUE_CONSTRAINTS = {
  movies_slug_key: ['MOVIE.SLUG_TAKEN', 'slug', 'Slug is already in use'],
  movies_tmdb_id_key: ['MOVIE.TMDB_TAKEN', 'tmdbId', 'This TMDB movie already exists'],
} as const;

export class MoviesService {
  constructor(
    private readonly db: Db,
    private readonly movies: MoviesRepository,
    private readonly showtimeUsage: MovieShowtimeUsage,
    private readonly audit: Pick<AuditLogsService, 'record'>,
  ) {}

  list(query: ListMoviesParams) {
    return this.movies.list(query);
  }

  async get(id: string): Promise<Movie> {
    const movie = await this.movies.findById(id);
    if (!movie) throw notFound();
    return movie;
  }

  create(input: NewMovie, actor: AuditContext): Promise<Movie> {
    return this.write(async (trx) => {
      const movie = await this.movies.create(trx, input);
      await this.audit.record(trx, {
        ...actor,
        action: 'movie.create',
        targetType: 'movie',
        targetId: movie.id,
        changes: diffChanges(emptyMovie, movie, MOVIE_EDITABLE_FIELDS),
      });
      return movie;
    });
  }

  update(id: string, changes: MovieChanges, actor: AuditContext): Promise<Movie> {
    return this.write(async (trx) => {
      const before = await this.movies.lockById(trx, id);
      if (!before) throw notFound();

      if (before.status === 'published') {
        const cleared = PUBLISH_REQUIRED_FIELDS.find((field) => changes[field] === null);
        if (cleared)
          throw new MovieException(
            'MOVIE.INCOMPLETE',
            'A published movie must keep its duration, release date, age rating and poster',
            cleared,
          );
      }
      // Screenings keep the duration they were scheduled with, so a change would leave them stale.
      if (
        changes.durationMinutes !== undefined &&
        changes.durationMinutes !== before.durationMinutes
      ) {
        const usage = (await this.showtimeUsage.with(trx).byMovieIds([id])).get(id);
        if (usage?.hasRunning || usage?.hasUpcoming)
          throw new MovieException(
            'MOVIE.SCHEDULED',
            'Cancel or finish the running and upcoming screenings before changing the duration',
            'durationMinutes',
          );
      }

      const after = await this.movies.update(trx, id, changes);
      const diff = diffChanges(before, after, MOVIE_EDITABLE_FIELDS);
      if (Object.keys(diff).length)
        await this.audit.record(trx, {
          ...actor,
          action: 'movie.update',
          targetType: 'movie',
          targetId: id,
          changes: diff,
        });
      return after;
    });
  }

  /** Only a draft no screening has ever referenced, cancelled ones included. */
  delete(id: string, actor: AuditContext): Promise<void> {
    return this.write(async (trx) => {
      const movie = await this.movies.lockById(trx, id);
      if (!movie) throw notFound();
      if (movie.status !== 'draft')
        throw new MovieException(
          'MOVIE.NOT_DRAFT',
          'Archive a published movie instead of deleting it',
        );
      if ((await this.showtimeUsage.with(trx).byMovieIds([id])).has(id))
        throw new MovieException('MOVIE.IN_USE', 'Screenings reference this movie');

      await this.movies.delete(trx, id);
      await this.audit.record(trx, {
        ...actor,
        action: 'movie.delete',
        targetType: 'movie',
        targetId: id,
        changes: diffChanges(movie, emptyMovie, ['title', 'slug', 'tmdbId']),
      });
    });
  }

  private async write<T>(work: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
    try {
      return await this.db.transaction(work);
    } catch (err) {
      throw toConflict(err) ?? err;
    }
  }
}

const emptyMovie = Object.fromEntries(
  MOVIE_EDITABLE_FIELDS.map((field) => [field, null]),
) as unknown as Movie;

function notFound() {
  return new MovieException('MOVIE.NOT_FOUND', 'Movie not found');
}

function toConflict(err: unknown): MovieException | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const { code, constraint } = err as { code?: unknown; constraint?: unknown };
  if (code !== '23505' || typeof constraint !== 'string' || !(constraint in UNIQUE_CONSTRAINTS))
    return undefined;
  const [errorCode, field, message] =
    UNIQUE_CONSTRAINTS[constraint as keyof typeof UNIQUE_CONSTRAINTS];
  return new MovieException(errorCode, message, field, err);
}
