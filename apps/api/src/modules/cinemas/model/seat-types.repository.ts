import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { SeatType } from './seat-types.model';

const columns = [
  'code',
  'name',
  'width',
  'max_occupancy as maxOccupancy',
  'created_at as createdAt',
  'updated_at as updatedAt',
];

export class SeatTypesRepository {
  constructor(private readonly db: Db) {}

  async findByCodes(codes: readonly string[], db: Db = this.db) {
    const rows = await db('seat_types')
      .whereIn('code', codes)
      .orderBy('code')
      .select<SeatType[]>(columns);
    return new Map(rows.map((row) => [row.code, row]));
  }

  async lockWidths(trx: Knex.Transaction, codes: readonly string[]) {
    const types = await trx('seat_types')
      .whereIn('code', [...new Set(codes)])
      .orderBy('code')
      .forShare()
      .select<Pick<SeatType, 'code' | 'width'>[]>('code', 'width');
    return new Map(types.map((t) => [t.code, t.width]));
  }
}
