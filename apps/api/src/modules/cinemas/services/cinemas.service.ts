import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { inCinemaScope, scopeToCinema, type AuthContext } from '@/common/auth';
import { diffChanges, type AuditContext, type AuditLogsService } from '@/modules/audit-logs';
import { CinemaException, type CinemaErrorCode } from '../cinemas.errors';
import {
  CINEMA_EDITABLE_FIELDS,
  type Cinema,
  type CinemaChanges,
  type ListCinemasParams,
  type NewCinema,
} from '../model/cinemas.model';
import type { CinemasRepository } from '../model/cinemas.repository';
import type { CinemaEmployees } from './cinema-employees';
import { assertCinemaTransition, requiresShowtimeCheck } from './cinemas.policy';
import type { CinemaShowtimeUsage } from './showtime-usage';

/** Constraint names from the catalog and cinema-scope migrations. */
const CONSTRAINT_ERRORS = {
  '23505': {
    cinemas_slug_key: ['CINEMA.SLUG_TAKEN', 'Slug is already in use', 'slug'],
  },
  '23503': {
    rooms_cinema_id_fkey: ['CINEMA.IN_USE', 'Delete the rooms in this cinema first'],
    users_cinema_id_fkey: ['CINEMA.IN_USE', 'Reassign employees from this cinema first'],
    showtimes_cinema_id_fkey: ['CINEMA.IN_USE', 'Screenings reference this cinema'],
    cinema_combos_cinema_id_fkey: ['CINEMA.IN_USE', 'Remove cinema combo overrides first'],
    price_lists_cinema_id_fkey: ['CINEMA.IN_USE', 'Remove cinema price lists first'],
    audit_logs_cinema_id_fkey: ['CINEMA.IN_USE', 'Audit history references this cinema'],
  },
} as const satisfies Record<string, Record<string, readonly [CinemaErrorCode, string, string?]>>;

export class CinemasService {
  constructor(
    private readonly db: Db,
    private readonly cinemas: CinemasRepository,
    private readonly showtimeUsage: CinemaShowtimeUsage,
    private readonly employees: CinemaEmployees,
    private readonly audit: Pick<AuditLogsService, 'record'>,
  ) {}

  list(query: Omit<ListCinemasParams, 'cinemaId'>, auth: AuthContext) {
    return this.cinemas.list({ ...query, cinemaId: scopeToCinema(auth) });
  }

  async get(id: string, auth: AuthContext): Promise<Cinema> {
    if (!inCinemaScope(auth, id)) throw notFound();
    const cinema = await this.cinemas.findById(id);
    if (!cinema) throw notFound();
    return cinema;
  }

  create(input: NewCinema, actor: AuditContext): Promise<Cinema> {
    return this.write(async (trx) => {
      const cinema = await this.cinemas.create(trx, input);
      await this.audit.record(trx, {
        ...actor,
        action: 'cinema.create',
        targetType: 'cinema',
        targetId: cinema.id,
        changes: diffChanges<Partial<Cinema>>({}, cinema, [...CINEMA_EDITABLE_FIELDS, 'status']),
      });
      return cinema;
    });
  }

  update(id: string, changes: CinemaChanges, actor: AuditContext): Promise<Cinema> {
    return this.write(async (trx) => {
      const before = await this.cinemas.lockById(trx, id);
      if (!before) throw notFound();

      if (before.status === 'closed') {
        throw new CinemaException('CINEMA.CLOSED', 'Closed cinemas cannot be modified');
      }

      if (changes.status !== undefined && changes.status !== before.status) {
        assertCinemaTransition(before.status, changes.status);
        if (requiresShowtimeCheck(before.status, changes.status)) {
          const usage = (await this.showtimeUsage.with(trx).byCinemaIds([id])).get(id);
          if (usage?.hasRunning || usage?.hasUpcoming) {
            throw new CinemaException(
              'CINEMA.SCHEDULED',
              'Cancel or finish running and upcoming screenings before deactivating or closing this cinema',
              'status',
            );
          }
        }
        if (
          changes.status === 'closed' &&
          (await this.employees.with(trx).assignedCinemaIds([id])).has(id)
        ) {
          throw new CinemaException(
            'CINEMA.IN_USE',
            'Reassign employees from this cinema before closing it',
            'status',
          );
        }
      }

      const after = await this.cinemas.update(trx, id, changes);

      const fieldDiff = diffChanges(before, after, CINEMA_EDITABLE_FIELDS);
      if (Object.keys(fieldDiff).length) {
        await this.audit.record(trx, {
          ...actor,
          action: 'cinema.update',
          targetType: 'cinema',
          targetId: id,
          changes: fieldDiff,
        });
      }

      if (before.status !== after.status) {
        await this.audit.record(trx, {
          ...actor,
          action: 'cinema.status_change',
          targetType: 'cinema',
          targetId: id,
          changes: { status: [before.status, after.status] },
        });
      }

      return after;
    });
  }

  /**
   * Only a draft cinema with no rooms, assigned employees, screenings or other references.
   * Table-level references are enforced by Postgres ON DELETE RESTRICT and mapped to CINEMA.IN_USE.
   */
  delete(id: string, actor: AuditContext): Promise<void> {
    return this.write(async (trx) => {
      const cinema = await this.cinemas.lockById(trx, id);
      if (!cinema) throw notFound();
      if (cinema.status !== 'draft') {
        throw new CinemaException('CINEMA.NOT_DRAFT', 'Only draft cinemas can be deleted');
      }
      if ((await this.showtimeUsage.with(trx).byCinemaIds([id])).has(id)) {
        throw new CinemaException('CINEMA.IN_USE', 'Screenings reference this cinema');
      }

      await this.cinemas.delete(trx, id);
      await this.audit.record(trx, {
        ...actor,
        action: 'cinema.delete',
        targetType: 'cinema',
        targetId: id,
        changes: diffChanges<Partial<Cinema>>(cinema, {}, ['name', 'slug', 'province']),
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

function notFound() {
  return new CinemaException('CINEMA.NOT_FOUND', 'Cinema not found');
}

function toConflict(err: unknown): CinemaException | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const { code, constraint } = err as { code?: unknown; constraint?: unknown };
  if (typeof code !== 'string') return undefined;
  if (typeof constraint === 'string') {
    const byConstraint: Record<string, readonly [CinemaErrorCode, string, string?]> | undefined =
      CONSTRAINT_ERRORS[code as keyof typeof CONSTRAINT_ERRORS];
    const match = byConstraint?.[constraint];
    if (match) {
      const [errorCode, message, field] = match;
      return new CinemaException(errorCode, message, field, err);
    }
  }
  if (code === '23503') {
    return new CinemaException(
      'CINEMA.IN_USE',
      'Cinema is referenced by other records',
      undefined,
      err,
    );
  }
  return undefined;
}
