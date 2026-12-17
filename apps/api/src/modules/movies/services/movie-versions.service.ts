import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { fromConstraint, type ConstraintErrors } from '@/common/errors';
import { diffChanges, type AuditContext, type AuditLogsService } from '@/modules/audit-logs';
import { MovieException, type MovieErrorCode } from '../movies.errors';
import {
  MOVIE_VERSION_EDITABLE_FIELDS,
  MOVIE_VERSION_FORMAT_FIELDS,
  type ListMovieVersionsParams,
  type MovieVersion,
  type MovieVersionChanges,
  type NewMovieVersion,
} from '../model/movie-versions.model';
import type { MovieVersionsRepository } from '../model/movie-versions.repository';
import type { MoviesRepository } from '../model/movies.repository';
import type { MovieShowtimeUsage } from './showtime-usage';

const CONSTRAINT_ERRORS = {
  '23505': {
    movie_versions_movie_id_dimension_experience_audio_language_key: [
      'MOVIE_VERSION.DUPLICATE',
      'The movie already has a version with this format and these languages',
    ],
  },
  // A screening created after the usage check still points at the version.
  '23503': {
    showtimes_movie_version_id_movie_id_fkey: [
      'MOVIE_VERSION.IN_USE',
      'Screenings reference this version',
    ],
  },
} as const satisfies ConstraintErrors<MovieErrorCode>;

/**
 * Locks the movie before the version, the order scheduling uses, so neither side deadlocks.
 * Serialize removals on the parent so two writers cannot both remove the last active versions.
 */
export class MovieVersionsService {
  constructor(
    private readonly db: Db,
    private readonly movies: MoviesRepository,
    private readonly versions: MovieVersionsRepository,
    private readonly showtimeUsage: MovieShowtimeUsage,
    private readonly audit: Pick<AuditLogsService, 'record'>,
  ) {}

  async list(movieId: string, query: ListMovieVersionsParams) {
    if (!(await this.movies.findById(movieId))) throw movieNotFound();
    return this.versions.listByMovie(movieId, query);
  }

  /** Any movie status: versions are set up before #109 publishes the movie. */
  create(movieId: string, input: NewMovieVersion, actor: AuditContext): Promise<MovieVersion> {
    return this.write(async (trx) => {
      if (!(await this.movies.lockById(trx, movieId, 'share'))) throw movieNotFound();
      const version = await this.versions.create(trx, movieId, input);
      await this.audit.record(trx, {
        ...actor,
        action: 'movie_version.create',
        targetType: 'movie_version',
        targetId: version.id,
        changes: diffChanges<Partial<MovieVersion>>({}, version, [
          'movieId',
          ...MOVIE_VERSION_EDITABLE_FIELDS,
        ]),
      });
      return version;
    });
  }

  /**
   * A referenced version keeps its format and languages, cancelled screenings included: a ticket
   * must still show what was sold. It can stop being offered once no screening is running or upcoming.
   */
  update(id: string, changes: MovieVersionChanges, actor: AuditContext): Promise<MovieVersion> {
    return this.write(async (trx) => {
      const { movie, version: before } = await this.lock(
        trx,
        id,
        changes.status === 'inactive' ? 'update' : 'share',
      );
      const changedFormat = MOVIE_VERSION_FORMAT_FIELDS.find(
        (field) => changes[field] !== undefined && changes[field] !== before[field],
      );
      const deactivating = changes.status === 'inactive' && before.status === 'active';

      if (changedFormat || deactivating) {
        const usage = (await this.showtimeUsage.with(trx).byVersionIds([id])).get(id);
        if (changedFormat && usage)
          throw new MovieException(
            'MOVIE_VERSION.IN_USE',
            'Screenings reference this version. Add a new version instead',
            changedFormat,
          );
        if (deactivating && (usage?.hasRunning || usage?.hasUpcoming))
          throw new MovieException(
            'MOVIE_VERSION.SCHEDULED',
            'Cancel or finish the running and upcoming screenings before deactivating the version',
            'status',
          );
      }

      if (deactivating && movie.status === 'published')
        await this.requireAnotherActive(trx, movie.id);

      const after = await this.versions.update(trx, id, changes);
      const diff = diffChanges(before, after, MOVIE_VERSION_EDITABLE_FIELDS);
      const fields = Object.keys(diff);
      if (fields.length)
        await this.audit.record(trx, {
          ...actor,
          action:
            fields.length === 1 && fields[0] === 'status'
              ? 'movie_version.status_change'
              : 'movie_version.update',
          targetType: 'movie_version',
          targetId: id,
          changes: diff,
        });
      return after;
    });
  }

  /** Only a version no screening has ever referenced, cancelled ones included. */
  delete(id: string, actor: AuditContext): Promise<void> {
    return this.write(async (trx) => {
      const { movie, version } = await this.lock(trx, id, 'update');
      if ((await this.showtimeUsage.with(trx).byVersionIds([id])).has(id))
        throw new MovieException('MOVIE_VERSION.IN_USE', 'Screenings reference this version');

      if (version.status === 'active' && movie.status === 'published')
        await this.requireAnotherActive(trx, movie.id);

      await this.versions.delete(trx, id);
      await this.audit.record(trx, {
        ...actor,
        action: 'movie_version.delete',
        targetType: 'movie_version',
        targetId: id,
        changes: diffChanges<Partial<MovieVersion>>(version, {}, [
          'movieId',
          ...MOVIE_VERSION_FORMAT_FIELDS,
        ]),
      });
    });
  }

  private async requireAnotherActive(trx: Knex.Transaction, movieId: string) {
    if ((await this.versions.countActive(movieId, trx)) <= 1)
      throw new MovieException(
        'MOVIE_VERSION.LAST_ACTIVE',
        'Activate another version or archive the movie first',
      );
  }

  private async lock(trx: Knex.Transaction, id: string, mode: 'share' | 'update') {
    const found = await this.versions.findById(id, trx);
    if (!found) throw versionNotFound();
    const movie = await this.movies.lockById(trx, found.movieId, mode);
    if (!movie) throw versionNotFound();
    const version = await this.versions.lockById(trx, id);
    if (!version) throw versionNotFound();
    return { movie, version };
  }

  private async write<T>(work: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
    try {
      return await this.db.transaction(work);
    } catch (err) {
      throw fromConstraint(err, CONSTRAINT_ERRORS, MovieException) ?? err;
    }
  }
}

function movieNotFound() {
  return new MovieException('MOVIE.NOT_FOUND', 'Movie not found');
}

function versionNotFound() {
  return new MovieException('MOVIE_VERSION.NOT_FOUND', 'Movie version not found');
}
