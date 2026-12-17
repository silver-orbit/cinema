import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { fromConstraint, type ConstraintErrors } from '@/common/errors';
import { diffChanges, type AuditContext, type AuditLogsService } from '@/modules/audit-logs';
import { ComboException, type ComboErrorCode } from '../combos.errors';
import {
  COMBO_EDITABLE_FIELDS,
  normalizeComboCode,
  type Combo,
  type ComboChanges,
  type ListCombosParams,
  type NewCombo,
} from '../model/combos.model';
import type { CombosRepository } from '../model/combos.repository';

/** Constraint names from the catalog migrations. */
const CONSTRAINT_ERRORS = {
  '23505': {
    combos_code_key: ['COMBO.CODE_TAKEN', 'Combo code is already in use', 'code'],
  },
  '23503': {
    cinema_combos_combo_id_fkey: [
      'COMBO.IN_USE',
      'Remove cinema combo offerings before deleting this combo',
    ],
  },
} as const satisfies ConstraintErrors<ComboErrorCode>;

export class CombosService {
  constructor(
    private readonly db: Db,
    private readonly combos: CombosRepository,
    private readonly audit: Pick<AuditLogsService, 'record'>,
  ) {}

  list(query: ListCombosParams) {
    return this.combos.list(query);
  }

  async get(id: string): Promise<Combo> {
    const combo = await this.combos.findById(id);
    if (!combo) throw notFound();
    return combo;
  }

  create(input: NewCombo, actor: AuditContext): Promise<Combo> {
    const sanitized = sanitizeNewCombo(input);
    return this.write(async (trx) => {
      const combo = await this.combos.create(trx, sanitized);
      await this.audit.record(trx, {
        ...actor,
        action: 'combo.create',
        targetType: 'combo',
        targetId: combo.id,
        changes: diffChanges<Partial<Combo>>({}, combo, [...COMBO_EDITABLE_FIELDS, 'status']),
      });
      return combo;
    });
  }

  update(id: string, changes: ComboChanges, actor: AuditContext): Promise<Combo> {
    const sanitized = sanitizeChanges(changes);
    return this.write(async (trx) => {
      const before = await this.combos.lockById(trx, id);
      if (!before) throw notFound();

      const after = await this.combos.update(trx, id, sanitized);

      const fieldDiff = diffChanges(before, after, COMBO_EDITABLE_FIELDS);
      if (Object.keys(fieldDiff).length) {
        await this.audit.record(trx, {
          ...actor,
          action: 'combo.update',
          targetType: 'combo',
          targetId: id,
          changes: fieldDiff,
        });
      }

      if (before.status !== after.status) {
        await this.audit.record(trx, {
          ...actor,
          action: 'combo.status_change',
          targetType: 'combo',
          targetId: id,
          changes: { status: [before.status, after.status] },
        });
      }

      return after;
    });
  }

  /**
   * Only combos unreferenced by cinema offerings (and future historical records) can be deleted.
   * Table-level references are enforced by Postgres ON DELETE RESTRICT and mapped to COMBO.IN_USE.
   */
  delete(id: string, actor: AuditContext): Promise<void> {
    return this.write(async (trx) => {
      const combo = await this.combos.lockById(trx, id);
      if (!combo) throw notFound();

      await this.combos.delete(trx, id);
      await this.audit.record(trx, {
        ...actor,
        action: 'combo.delete',
        targetType: 'combo',
        targetId: id,
        changes: diffChanges<Partial<Combo>>(combo, {}, [...COMBO_EDITABLE_FIELDS, 'status']),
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

function sanitizeNewCombo(input: NewCombo): NewCombo {
  return {
    code: normalizeComboCode(input.code),
    name: input.name,
    price: input.price,
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
    ...(input.status !== undefined ? { status: input.status } : {}),
  };
}

function sanitizeChanges(changes: ComboChanges): ComboChanges {
  const patch: ComboChanges = {};
  for (const field of COMBO_EDITABLE_FIELDS) {
    if (changes[field] !== undefined) {
      (patch as Record<string, unknown>)[field] =
        field === 'code' ? normalizeComboCode(changes.code!) : changes[field];
    }
  }
  if (changes.status !== undefined) patch.status = changes.status;
  return patch;
}

function notFound() {
  return new ComboException('COMBO.NOT_FOUND', 'Combo not found');
}
