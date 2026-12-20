import { constraintTransaction, type ConstraintErrors } from '@/common/errors';
import { diffChanges, type AuditContext, type AuditWriter } from '@/modules/audit-logs';
import type { Db } from '@repo/backend/database';
import { SeatTypeException, type SeatTypeErrorCode } from '../cinemas.errors';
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
} as const satisfies ConstraintErrors<SeatTypeErrorCode>;

const write = constraintTransaction(CONSTRAINT_ERRORS, SeatTypeException);

export class SeatTypesService {
  constructor(
    private readonly db: Db,
    private readonly seatTypes: SeatTypesRepository,
    private readonly audit: AuditWriter,
  ) {}

  list(query: ListSeatTypesParams) {
    return this.seatTypes.list(query);
  }

  create(input: NewSeatType, actor: AuditContext): Promise<SeatType> {
    return write(this.db, async (trx) => {
      const created = await this.seatTypes.with(trx).create(input);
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
    return write(this.db, async (trx) => {
      const seatTypes = this.seatTypes.with(trx);
      const before = await seatTypes.lockByCode(code);
      if (!before) throw notFound();

      const widthChanged = changes.width !== undefined && changes.width !== before.width;
      const occupancyChanged =
        changes.maxOccupancy !== undefined && changes.maxOccupancy !== before.maxOccupancy;

      if ((widthChanged || occupancyChanged) && (await seatTypes.hasSeats(code))) {
        throw new SeatTypeException(
          'SEAT_TYPE.IN_USE',
          'Cannot change width or maxOccupancy while seats use this seat type',
          widthChanged ? 'width' : 'maxOccupancy',
        );
      }

      const after = await seatTypes.update(code, changes);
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
    return write(this.db, async (trx) => {
      const seatTypes = this.seatTypes.with(trx);
      const seatType = await seatTypes.lockByCode(code);
      if (!seatType) throw notFound();

      await seatTypes.delete(code);
      await this.audit.record(trx, {
        ...actor,
        action: 'seat_type.delete',
        targetType: 'seat_type',
        targetKey: code,
        changes: diffChanges<Partial<SeatType>>(seatType, {}, SEAT_TYPE_EDITABLE_FIELDS),
      });
    });
  }
}

function notFound() {
  return new SeatTypeException('SEAT_TYPE.NOT_FOUND', 'Seat type not found');
}
