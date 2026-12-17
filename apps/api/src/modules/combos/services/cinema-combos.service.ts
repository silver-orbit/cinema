import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import { inCinemaScope, type AuthContext } from '@/common/auth';
import { fromConstraint, type ConstraintErrors } from '@/common/errors';
import { diffChanges, type AuditContext, type AuditLogsService } from '@/modules/audit-logs';
import { ComboException, type ComboErrorCode } from '../combos.errors';
import {
  CINEMA_COMBO_EDITABLE_FIELDS,
  type CinemaCombo,
  type CinemaComboOffering,
  type ListCinemaCombosParams,
  type ListPublicCinemaCombosParams,
  type PublicCinemaCombo,
  type UpsertCinemaComboInput,
} from '../model/combos.model';
import type { CombosRepository } from '../model/combos.repository';
import type { ComboCinemas } from './cinema-reader';

const CONSTRAINT_ERRORS = {
  '23503': {
    cinema_combos_cinema_id_fkey: ['COMBO.NOT_FOUND', 'Cinema not found'],
    cinema_combos_combo_id_fkey: ['COMBO.NOT_FOUND', 'Combo not found'],
  },
} as const satisfies ConstraintErrors<ComboErrorCode>;

export class CinemaCombosService {
  constructor(
    private readonly db: Db,
    private readonly combos: CombosRepository,
    private readonly cinemas: ComboCinemas,
    private readonly audit: Pick<AuditLogsService, 'record'>,
  ) {}

  async listPublic(
    cinemaId: string,
    query: ListPublicCinemaCombosParams,
  ): Promise<Page<PublicCinemaCombo>> {
    const cinema = await this.cinemas.findById(cinemaId);
    if (!cinema || cinema.status !== 'active') {
      throw notFound('Cinema not found');
    }
    return this.combos.listAvailableByCinema(cinemaId, query, this.db);
  }

  async list(
    cinemaId: string,
    query: ListCinemaCombosParams,
    auth: AuthContext,
  ): Promise<Page<CinemaComboOffering>> {
    if (!inCinemaScope(auth, cinemaId)) throw notFound('Cinema not found');
    const cinema = await this.cinemas.findById(cinemaId);
    if (!cinema) throw notFound('Cinema not found');

    return this.combos.listOfferingsByCinema(cinemaId, query, this.db);
  }

  async get(cinemaId: string, comboId: string, auth: AuthContext): Promise<CinemaComboOffering> {
    if (!inCinemaScope(auth, cinemaId)) throw notFound('Cinema not found');
    const cinema = await this.cinemas.findById(cinemaId);
    if (!cinema) throw notFound('Cinema not found');

    const offering = await this.combos.findOffering(cinemaId, comboId, this.db);
    if (!offering) throw notFound('Cinema combo offering not found');
    return offering;
  }

  /**
   * Idempotently creates or updates a cinema combo offering.
   * Locks parent cinema and catalog combo first in deterministic order inside the transaction.
   */
  async upsert(
    cinemaId: string,
    comboId: string,
    input: UpsertCinemaComboInput,
    auth: AuthContext,
    actor: AuditContext,
  ): Promise<CinemaComboOffering> {
    if (!inCinemaScope(auth, cinemaId)) throw notFound('Cinema not found');
    const sanitized: UpsertCinemaComboInput = {
      active: input.active,
      priceOverride: input.priceOverride,
    };

    return this.write(async (trx) => {
      const cinema = await this.cinemas.lockById(trx, cinemaId, 'share');
      if (!cinema) throw notFound('Cinema not found');
      if (cinema.status === 'closed') {
        throw new ComboException(
          'COMBO.CINEMA_CLOSED',
          'Closed cinemas cannot manage combo offerings',
        );
      }

      const combo = await this.combos.lockById(trx, comboId, 'share');
      if (!combo) throw notFound('Combo not found');

      const before = await this.combos.lockOffering(trx, cinemaId, comboId);
      const after = await this.combos.upsertOffering(trx, cinemaId, comboId, sanitized);

      const targetKey = `${cinemaId}:${comboId}`;
      if (!before) {
        await this.audit.record(trx, {
          ...actor,
          action: 'cinema_combo.create',
          targetType: 'cinema_combo',
          targetKey,
          cinemaId,
          changes: diffChanges<Partial<CinemaCombo>>({}, after, CINEMA_COMBO_EDITABLE_FIELDS),
        });
      } else {
        const changes = diffChanges(before, after, CINEMA_COMBO_EDITABLE_FIELDS);
        if (Object.keys(changes).length) {
          await this.audit.record(trx, {
            ...actor,
            action: 'cinema_combo.update',
            targetType: 'cinema_combo',
            targetKey,
            cinemaId,
            changes,
          });
        }
      }

      return {
        ...after,
        code: combo.code,
        name: combo.name,
        description: combo.description,
        imageUrl: combo.imageUrl,
        catalogPrice: combo.price,
        comboStatus: combo.status,
        effectivePrice: after.priceOverride ?? combo.price,
      };
    });
  }

  /**
   * Removes only the cinema offering link; the catalog combo itself is preserved.
   * Any table-level ON DELETE RESTRICT reference maps to 409 COMBO.IN_USE.
   */
  async delete(
    cinemaId: string,
    comboId: string,
    auth: AuthContext,
    actor: AuditContext,
  ): Promise<void> {
    if (!inCinemaScope(auth, cinemaId)) throw notFound('Cinema not found');

    return this.write(async (trx) => {
      const cinema = await this.cinemas.lockById(trx, cinemaId, 'share');
      if (!cinema) throw notFound('Cinema not found');
      if (cinema.status === 'closed') {
        throw new ComboException(
          'COMBO.CINEMA_CLOSED',
          'Closed cinemas cannot manage combo offerings',
        );
      }

      const combo = await this.combos.lockById(trx, comboId, 'share');
      if (!combo) throw notFound('Combo not found');

      const before = await this.combos.lockOffering(trx, cinemaId, comboId);
      if (!before) throw notFound('Cinema combo offering not found');

      try {
        await this.combos.deleteOffering(trx, cinemaId, comboId);
      } catch (err) {
        if (isForeignKeyViolation(err)) {
          throw new ComboException(
            'COMBO.IN_USE',
            'Cinema combo offering is referenced by existing records',
            undefined,
            err,
          );
        }
        throw err;
      }

      await this.audit.record(trx, {
        ...actor,
        action: 'cinema_combo.delete',
        targetType: 'cinema_combo',
        targetKey: `${cinemaId}:${comboId}`,
        cinemaId,
        changes: diffChanges<Partial<CinemaCombo>>(before, {}, CINEMA_COMBO_EDITABLE_FIELDS),
      });
    });
  }

  private async write<T>(work: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
    try {
      return await this.db.transaction(work);
    } catch (err) {
      throw fromConstraint(err, CONSTRAINT_ERRORS, ComboException) ?? err;
    }
  }
}

function notFound(message: string) {
  return new ComboException('COMBO.NOT_FOUND', message);
}

function isForeignKeyViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === '23503';
}
