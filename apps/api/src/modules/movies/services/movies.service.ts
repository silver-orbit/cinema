import { constraintTransaction, type ConstraintErrors } from '@/common/errors';
import {
  diffChanges,
  type AuditAction,
  type AuditContext,
  type AuditWriter,
} from '@/modules/audit-logs';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { MovieVersionsRepository } from '../model/movie-versions.repository';
import {
  MOVIE_EDITABLE_FIELDS,
  PUBLISH_REQUIRED_FIELDS,
  type ListMoviesParams,
  type Movie,
  type MovieChanges,
  type NewMovie,
} from '../model/movies.model';
import type { MoviesRepository } from '../model/movies.repository';
import { MovieException, type MovieErrorCode } from '../movies.errors';
import type { MovieShowtimeUsage } from './movies.ports';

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

const write = constraintTransaction(CONSTRAINT_ERRORS, MovieException);

export class MoviesService {
  constructor(
    private readonly db: Db,
    private readonly movies: MoviesRepository,
    private readonly versions: MovieVersionsRepository,
    private readonly showtimeUsage: MovieShowtimeUsage,
    private readonly audit: AuditWriter,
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
    return write(this.db, async (trx) => {
      const movie = await this.movies.with(trx).create(input);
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
    return write(this.db, async (trx) => {
      const movies = this.movies.with(trx);
      const before = await movies.lockById(id);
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
        const usage = (await this.showtimeUsage.byMovieIds(trx, [id])).get(id);
        if (usage?.hasRunning || usage?.hasUpcoming)
          throw new MovieException(
            'MOVIE.SCHEDULED',
            'Cancel or finish the running and upcoming screenings before changing the duration',
            'durationMinutes',
          );
      }

      const after = await movies.update(id, changes);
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
    return write(this.db, async (trx) => {
      const movies = this.movies.with(trx);
      const movie = await movies.lockById(id);
      if (!movie) throw notFound();
      if (movie.status !== 'draft')
        throw new MovieException(
          'MOVIE.NOT_DRAFT',
          'Archive a published movie instead of deleting it',
        );
      if ((await this.showtimeUsage.byMovieIds(trx, [id])).has(id))
        throw new MovieException('MOVIE.IN_USE', 'Screenings reference this movie');

      await movies.delete(id);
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
    return write(this.db, async (trx) => {
      // FOR UPDATE also waits out version writes, which lock the parent movie.
      const movie = await this.movies.with(trx).lockById(id);
      if (!movie) throw notFound();
      if (movie.status === 'published') return movie;

      const missing: string[] = PUBLISH_REQUIRED_FIELDS.filter((field) => movie[field] === null);
      if (!(await this.versions.with(trx).countActive(id))) missing.push('versions');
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
    return write(this.db, async (trx) => {
      // Scheduling holds the movie FOR SHARE until it commits, so the usage read below is final.
      const movie = await this.movies.with(trx).lockById(id);
      if (!movie) throw notFound();
      if (movie.status === 'archived') return movie;
      if (movie.status !== 'published')
        throw new MovieException(
          'MOVIE.NOT_PUBLISHED',
          'Only a published movie can be archived. Delete the draft instead',
        );
      const usage = (await this.showtimeUsage.byMovieIds(trx, [id])).get(id);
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
    action: Extract<AuditAction, `movie.${'publish' | 'archive'}`>,
    actor: AuditContext,
  ): Promise<Movie> {
    const after = await this.movies.with(trx).updateStatus(movie.id, status);
    await this.audit.record(trx, {
      ...actor,
      action,
      targetType: 'movie',
      targetId: movie.id,
      changes: { status: [movie.status, status] },
    });
    return after;
  }
}

function notFound() {
  return new MovieException('MOVIE.NOT_FOUND', 'Movie not found');
}
