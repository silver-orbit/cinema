import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { diffChanges, type AuditContext, type AuditLogsService } from '@/modules/audit-logs';
import { SeatTypeException, type SeatTypeErrorCode } from '../seat-types.errors';
import {
  SEAT_TYPE_EDITABLE_FIELDS,
  type ListSeatTypesParams,
  type NewSeatType,
  type SeatType,
  type SeatTypeChanges,
} from '../model/seat-types.model';
import type { SeatTypesRepository } from '../model/seat-types.repository';

/** Constraint names from the catalog migrations. */
const CONSTRAINT_ERRORS = {
  '23505': {
    seat_types_pkey: ['SEAT_TYPE.CODE_TAKEN', 'Seat type code is already in use', 'code'],
  },
  '23503': {
    seats_seat_type_code_fkey: ['SEAT_TYPE.IN_USE', 'Seats in room layouts use this seat type'],
    seat_prices_seat_type_code_fkey: ['SEAT_TYPE.IN_USE', 'Price lists reference this seat type'],
  },
} as const satisfies Record<string, Record<string, readonly [SeatTypeErrorCode, string, string?]>>;

export class SeatTypesService {
  constructor(
    private readonly db: Db,
    private readonly seatTypes: SeatTypesRepository,
    private readonly audit: Pick<AuditLogsService, 'record'>,
  ) {}

  list(query: ListSeatTypesParams) {
    return this.seatTypes.list(query);
  }

  create(input: NewSeatType, actor: AuditContext): Promise<SeatType> {
    return this.write(async (trx) => {
      const created = await this.seatTypes.create(trx, input);
      await this.audit.record(trx, {
        ...actor,
        action: 'seat_type.create',
        targetType: 'seat_type',
        targetKey: created.code,
        changes: diffChanges<Partial<SeatType>>({}, created, [
          'code',
          ...SEAT_TYPE_EDITABLE_FIELDS,
        ]),
      });
      return created;
    });
  }

  update(code: string, changes: SeatTypeChanges, actor: AuditContext): Promise<SeatType> {
    return this.write(async (trx) => {
      const before = await this.seatTypes.lockByCode(trx, code);
      if (!before) throw notFound();

      const widthChanged = changes.width !== undefined && changes.width !== before.width;
      const occupancyChanged =
        changes.maxOccupancy !== undefined && changes.maxOccupancy !== before.maxOccupancy;

      if ((widthChanged || occupancyChanged) && (await this.seatTypes.hasSeats(trx, code))) {
        throw new SeatTypeException(
          'SEAT_TYPE.IN_USE',
          'Cannot change width or maxOccupancy while seats use this seat type',
          widthChanged ? 'width' : 'maxOccupancy',
        );
      }

      const after = await this.seatTypes.update(trx, code, changes);
      const diff = diffChanges(before, after, SEAT_TYPE_EDITABLE_FIELDS);
      if (Object.keys(diff).length) {
        await this.audit.record(trx, {
          ...actor,
          action: 'seat_type.update',
          targetType: 'seat_type',
          targetKey: code,
          changes: diff,
        });
      }
      return after;
    });
  }

  /**
   * Only seat types unused by both room layout seats and price lists can be deleted.
   * Both constraints are enforced by Postgres ON DELETE RESTRICT and mapped to SEAT_TYPE.IN_USE.
   */
  delete(code: string, actor: AuditContext): Promise<void> {
    return this.write(async (trx) => {
      const seatType = await this.seatTypes.lockByCode(trx, code);
      if (!seatType) throw notFound();

      await this.seatTypes.delete(trx, code);
      await this.audit.record(trx, {
        ...actor,
        action: 'seat_type.delete',
        targetType: 'seat_type',
        targetKey: code,
        changes: diffChanges<Partial<SeatType>>(seatType, {}, SEAT_TYPE_EDITABLE_FIELDS),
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
  return new SeatTypeException('SEAT_TYPE.NOT_FOUND', 'Seat type not found');
}

function toConflict(err: unknown): SeatTypeException | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const { code, constraint } = err as { code?: unknown; constraint?: unknown };
  if (typeof code !== 'string') return undefined;
  if (typeof constraint === 'string') {
    const byConstraint: Record<string, readonly [SeatTypeErrorCode, string, string?]> | undefined =
      CONSTRAINT_ERRORS[code as keyof typeof CONSTRAINT_ERRORS];
    const match = byConstraint?.[constraint];
    if (match) {
      const [errorCode, message, field] = match;
      return new SeatTypeException(errorCode, message, field, err);
    }
  }
  if (code === '23503') {
    return new SeatTypeException(
      'SEAT_TYPE.IN_USE',
      'Seat type is referenced by other records',
      undefined,
      err,
    );
  }
  return undefined;
}
