import { inCinemaScope, type AuthContext } from '@/common/auth';
import { constraintTransaction, type ConstraintErrors } from '@/common/errors';
import { type LockMode } from '@/common/lock-mode';
import { diffChanges, type AuditWriter, type Operator } from '@/modules/audit-logs';
import type { Cinema } from '@/modules/cinemas';
import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import { ConcessionException, type ConcessionErrorCode } from '../concessions.errors';
import {
  CINEMA_CONCESSION_EDITABLE_FIELDS,
  type CinemaConcession,
  type CinemaConcessionOffering,
  type ListCinemaConcessionsParams,
  type ListPublicCinemaConcessionsParams,
  type PublicCinemaConcession,
  type UpsertCinemaConcessionInput,
} from '../model/concessions.model';
import type { ConcessionsRepository } from '../model/concessions.repository';

export type ConcessionCinemaStatus = Cinema['status'];

export type ConcessionCinema = {
  id: string;
  status: ConcessionCinemaStatus;
};

export interface ConcessionCinemas {
  findById(id: string): Promise<ConcessionCinema | undefined>;
  lockById(
    trx: Knex.Transaction,
    id: string,
    mode?: LockMode,
  ): Promise<ConcessionCinema | undefined>;
}

const CONSTRAINT_ERRORS = {
  '23503': {
    cinema_concessions_cinema_id_fkey: ['CONCESSION.NOT_FOUND', 'Cinema not found'],
    cinema_concessions_concession_id_fkey: ['CONCESSION.NOT_FOUND', 'Concession not found'],
  },
} as const satisfies ConstraintErrors<ConcessionErrorCode>;

const write = constraintTransaction(CONSTRAINT_ERRORS, ConcessionException);

export class CinemaConcessionsService {
  constructor(
    private readonly db: Db,
    private readonly concessions: ConcessionsRepository,
    private readonly cinemas: ConcessionCinemas,
    private readonly audit: AuditWriter,
  ) {}

  async listPublic(
    cinemaId: string,
    query: ListPublicCinemaConcessionsParams,
  ): Promise<Page<PublicCinemaConcession>> {
    const cinema = await this.cinemas.findById(cinemaId);
    if (!cinema || cinema.status !== 'active') {
      throw notFound('Cinema not found');
    }
    return this.concessions.listAvailableByCinema(cinemaId, query);
  }

  async list(
    cinemaId: string,
    query: ListCinemaConcessionsParams,
    auth: AuthContext,
  ): Promise<Page<CinemaConcessionOffering>> {
    if (!inCinemaScope(auth, cinemaId)) throw notFound('Cinema not found');
    const cinema = await this.cinemas.findById(cinemaId);
    if (!cinema) throw notFound('Cinema not found');

    return this.concessions.listOfferingsByCinema(cinemaId, query);
  }

  async get(
    cinemaId: string,
    concessionId: string,
    auth: AuthContext,
  ): Promise<CinemaConcessionOffering> {
    if (!inCinemaScope(auth, cinemaId)) throw notFound('Cinema not found');
    const cinema = await this.cinemas.findById(cinemaId);
    if (!cinema) throw notFound('Cinema not found');

    const offering = await this.concessions.findOffering(cinemaId, concessionId);
    if (!offering) throw notFound('Cinema concession offering not found');
    return offering;
  }

  /**
   * Idempotently creates or updates a cinema concession offering.
   * Locks parent cinema and catalog concession first in deterministic order inside the transaction.
   */
  async upsert(
    cinemaId: string,
    concessionId: string,
    input: UpsertCinemaConcessionInput,
    { auth, actor }: Operator,
  ): Promise<CinemaConcessionOffering> {
    if (!inCinemaScope(auth, cinemaId)) throw notFound('Cinema not found');
    const sanitized: UpsertCinemaConcessionInput = {
      active: input.active,
      priceOverride: input.priceOverride,
    };

    return write(this.db, async (trx) => {
      const concessions = this.concessions.with(trx);
      // An absent offering cannot be row-locked. Serialize PUTs on the cinema
      // before reading the previous state used to choose the audit action.
      const cinema = await this.cinemas.lockById(trx, cinemaId, 'update');
      if (!cinema) throw notFound('Cinema not found');
      if (cinema.status === 'closed') {
        throw new ConcessionException(
          'CONCESSION.CINEMA_CLOSED',
          'Closed cinemas cannot manage concession offerings',
        );
      }

      const concession = await concessions.lockById(concessionId, 'share');
      if (!concession) throw notFound('Concession not found');

      const before = await concessions.lockOffering(cinemaId, concessionId);
      const after = await concessions.upsertOffering(cinemaId, concessionId, sanitized);

      const targetKey = `${cinemaId}:${concessionId}`;
      if (!before) {
        await this.audit.record(trx, {
          ...actor,
          action: 'cinema_concession.create',
          targetType: 'cinema_concession',
          targetKey,
          cinemaId,
          changes: diffChanges<Partial<CinemaConcession>>(
            {},
            after,
            CINEMA_CONCESSION_EDITABLE_FIELDS,
          ),
        });
      } else {
        const changes = diffChanges(before, after, CINEMA_CONCESSION_EDITABLE_FIELDS);
        if (Object.keys(changes).length) {
          await this.audit.record(trx, {
            ...actor,
            action: 'cinema_concession.update',
            targetType: 'cinema_concession',
            targetKey,
            cinemaId,
            changes,
          });
        }
      }

      return {
        ...after,
        type: concession.type,
        code: concession.code,
        name: concession.name,
        description: concession.description,
        imageUrl: concession.imageUrl,
        catalogPrice: concession.price,
        concessionStatus: concession.status,
        effectivePrice: after.priceOverride ?? concession.price,
      };
    });
  }

  /**
   * Removes only the cinema offering link; the catalog concession itself is preserved.
   */
  async delete(cinemaId: string, concessionId: string, { auth, actor }: Operator): Promise<void> {
    if (!inCinemaScope(auth, cinemaId)) throw notFound('Cinema not found');

    return write(this.db, async (trx) => {
      const concessions = this.concessions.with(trx);
      const cinema = await this.cinemas.lockById(trx, cinemaId, 'share');
      if (!cinema) throw notFound('Cinema not found');
      if (cinema.status === 'closed') {
        throw new ConcessionException(
          'CONCESSION.CINEMA_CLOSED',
          'Closed cinemas cannot manage concession offerings',
        );
      }

      const concession = await concessions.lockById(concessionId, 'share');
      if (!concession) throw notFound('Concession not found');

      const before = await concessions.lockOffering(cinemaId, concessionId);
      if (!before) throw notFound('Cinema concession offering not found');

      await concessions.deleteOffering(cinemaId, concessionId);

      await this.audit.record(trx, {
        ...actor,
        action: 'cinema_concession.delete',
        targetType: 'cinema_concession',
        targetKey: `${cinemaId}:${concessionId}`,
        cinemaId,
        changes: diffChanges<Partial<CinemaConcession>>(
          before,
          {},
          CINEMA_CONCESSION_EDITABLE_FIELDS,
        ),
      });
    });
  }
}

function notFound(message: string) {
  return new ConcessionException('CONCESSION.NOT_FOUND', message);
}
