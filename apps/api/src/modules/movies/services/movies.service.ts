import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { fromConstraint, type ConstraintErrors } from '@/common/errors';
import { diffChanges, type AuditContext, type AuditLogsService } from '@/modules/audit-logs';
import { MovieException, type MovieErrorCode } from '../movies.errors';
import {
  MOVIE_EDITABLE_FIELDS,
  PUBLISH_REQUIRED_FIELDS,
  type ListMoviesParams,
  type Movie,
  type MovieChanges,
  type NewMovie,
} from '../model/movies.model';
import type { MovieVersionsRepository } from '../model/movie-versions.repository';
import type { MoviesRepository } from '../model/movies.repository';
import type { MovieShowtimeUsage } from './showtime-usage';

/** Constraint names from the catalog migration, mapped to the error a client can act on. */
const CONSTRAINT_ERRORS = {
  '23505': {
    movies_slug_key: ['MOVIE.SLUG_TAKEN', 'Slug is already in use', 'slug'],
    movies_tmdb_id_key: ['MOVIE.TMDB_TAKEN', 'This TMDB movie already exists', 'tmdbId'],
  },
  // A version, or a screening created after the usage check, still points at the movie.
  '23503': {
    movie_versions_movie_id_fkey: ['MOVIE.IN_USE', 'Delete the movie versions first'],
    showtimes_movie_id_fkey: ['MOVIE.IN_USE', 'Screenings reference this movie'],
  },
} as const satisfies ConstraintErrors<MovieErrorCode>;

export class MoviesService {
  constructor(
    private readonly db: Db,
    private readonly movies: MoviesRepository,
    private readonly versions: MovieVersionsRepository,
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
        changes: diffChanges<Partial<Movie>>({}, movie, MOVIE_EDITABLE_FIELDS),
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

  /**
   * Only a draft without versions that no screening has ever referenced, cancelled ones included.
   * The version check is left to the foreign key, which maps to MOVIE.IN_USE.
   */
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
        changes: diffChanges<Partial<Movie>>(movie, {}, ['title', 'slug', 'tmdbId']),
      });
    });
  }

  /**
   * Draft or archived → published. Every missing requirement comes back at once, with
   * `versions` standing for "add or reactivate a version", so the form can mark them all.
   * Publishing a published movie returns it unchanged and writes no audit entry.
   */
  publish(id: string, actor: AuditContext): Promise<Movie> {
    return this.write(async (trx) => {
      // FOR UPDATE also waits out version writes, which hold the movie FOR SHARE.
      const movie = await this.movies.lockById(trx, id);
      if (!movie) throw notFound();
      if (movie.status === 'published') return movie;

      const missing: string[] = PUBLISH_REQUIRED_FIELDS.filter((field) => movie[field] === null);
      if (!(await this.versions.countActive(id, trx))) missing.push('versions');
      if (missing.length)
        throw new MovieException(
          'MOVIE.INCOMPLETE',
          'Set the duration, release date, age rating and poster, and keep an active version before publishing',
          missing,
        );
      return this.changeStatus(trx, movie, 'published', 'movie.publish', actor);
    });
  }

  /**
   * Published → archived, which takes it off the public catalog. Running or upcoming screenings
   * block it; screenings are never cancelled here. Archiving an archived movie is a no-op.
   */
  archive(id: string, actor: AuditContext): Promise<Movie> {
    return this.write(async (trx) => {
      // Scheduling holds the movie FOR SHARE until it commits, so the usage read below is final.
      const movie = await this.movies.lockById(trx, id);
      if (!movie) throw notFound();
      if (movie.status === 'archived') return movie;
      if (movie.status !== 'published')
        throw new MovieException(
          'MOVIE.NOT_PUBLISHED',
          'Only a published movie can be archived. Delete the draft instead',
        );
      const usage = (await this.showtimeUsage.with(trx).byMovieIds([id])).get(id);
      if (usage?.hasRunning || usage?.hasUpcoming)
        throw new MovieException(
          'MOVIE.SCHEDULED',
          'Cancel or finish the running and upcoming screenings before archiving the movie',
        );
      return this.changeStatus(trx, movie, 'archived', 'movie.archive', actor);
    });
  }

  private async changeStatus(
    trx: Knex.Transaction,
    movie: Movie,
    status: Movie['status'],
    action: 'movie.publish' | 'movie.archive',
    actor: AuditContext,
  ): Promise<Movie> {
    const after = await this.movies.updateStatus(trx, movie.id, status);
    await this.audit.record(trx, {
      ...actor,
      action,
      targetType: 'movie',
      targetId: movie.id,
      changes: { status: [movie.status, status] },
    });
    return after;
  }

  private async write<T>(work: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
    try {
      return await this.db.transaction(work);
    } catch (err) {
      throw fromConstraint(err, CONSTRAINT_ERRORS, MovieException) ?? err;
    }
  }
}

function notFound() {
  return new MovieException('MOVIE.NOT_FOUND', 'Movie not found');
}
