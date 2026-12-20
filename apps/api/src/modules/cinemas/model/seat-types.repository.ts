import { toOffset, toOrderBy } from '@/common/requests';
import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import type {
  ListSeatTypesParams,
  NewSeatType,
  SeatType,
  SeatTypeChanges,
  SeatTypeEditableField,
  SeatTypeSortField,
} from './seat-types.model';

const columns = [
  'code',
  'name',
  'width',
  'max_occupancy as maxOccupancy',
  'created_at as createdAt',
  'updated_at as updatedAt',
];

/** The only columns a PATCH request can write; `code` is immutable. */
const EDITABLE_COLUMNS: Record<SeatTypeEditableField, string> = {
  name: 'name',
  width: 'width',
  maxOccupancy: 'max_occupancy',
};

const SORT_COLUMNS: Record<SeatTypeSortField, string> = {
  code: 'code',
  name: 'name',
  width: 'width',
  maxOccupancy: 'max_occupancy',
  createdAt: 'created_at',
};

export class SeatTypesRepository<T extends Db = Db> {
  constructor(private readonly db: T) {}

  with(trx: Knex.Transaction) {
    return new SeatTypesRepository(trx);
  }

  private byCode(code: string) {
    return this.db('seat_types').where({ code }).first<SeatType | undefined>(columns);
  }

  /** Acquires FOR UPDATE so concurrent layout saves (`lockWidths` FOR SHARE) serialize cleanly. */
  async lockByCode(this: SeatTypesRepository<Knex.Transaction>, code: string) {
    return this.byCode(code).forUpdate();
  }

  async findByCodes(codes: readonly string[]) {
    const rows = await this.db('seat_types')
      .whereIn('code', codes)
      .orderBy('code')
      .select<SeatType[]>(columns);
    return new Map(rows.map((row) => [row.code, row]));
  }

  async lockWidths(this: SeatTypesRepository<Knex.Transaction>, codes: readonly string[]) {
    const types = await this.db('seat_types')
      .whereIn('code', [...new Set(codes)])
      .orderBy('code')
      .forShare()
      .select<Pick<SeatType, 'code' | 'width'>[]>('code', 'width');
    return new Map(types.map((t) => [t.code, t.width]));
  }

  /** Checks whether any seat in any room layout (draft, published, or retired) uses this code. */
  async hasSeats(this: SeatTypesRepository<Knex.Transaction>, code: string): Promise<boolean> {
    const row = await this.db('seats').where({ seat_type_code: code }).first<{ id: string }>('id');
    return Boolean(row);
  }

  async list(query: ListSeatTypesParams): Promise<Page<SeatType>> {
    const filtered = this.db('seat_types');
    if (query.q) {
      const pattern = `%${escapeLike(query.q)}%`;
      filtered.where((w) => w.whereILike('code', pattern).orWhereILike('name', pattern));
    }
    if (query.width !== undefined) filtered.where('width', query.width);
    if (query.maxOccupancy !== undefined) filtered.where('max_occupancy', query.maxOccupancy);
    const { limit, offset } = toOffset(query);

    const [items, total] = await Promise.all([
      filtered
        .clone()
        .select<SeatType[]>(columns)
        .orderBy([...toOrderBy(query.sort, SORT_COLUMNS), { column: 'code', order: 'asc' }])
        .limit(limit)
        .offset(offset),
      filtered.clone().count<{ count: string }>({ count: '*' }).first(),
    ]);
    return { items, page: query.page, limit: query.limit, total: Number(total?.count ?? 0) };
  }

  async create(this: SeatTypesRepository<Knex.Transaction>, input: NewSeatType): Promise<SeatType> {
    const [row] = await this.db('seat_types')
      .insert({
        code: input.code,
        ...toColumns(input),
      })
      .returning<SeatType[]>(columns);
    return row!;
  }

  async update(
    this: SeatTypesRepository<Knex.Transaction>,
    code: string,
    changes: SeatTypeChanges,
  ): Promise<SeatType> {
    const [row] = await this.db('seat_types')
      .where({ code })
      .update({ ...toColumns(changes), updated_at: this.db.fn.now() })
      .returning<SeatType[]>(columns);
    return row!;
  }

  async delete(this: SeatTypesRepository<Knex.Transaction>, code: string): Promise<void> {
    await this.db('seat_types').where({ code }).delete();
  }
}

function toColumns(values: Partial<Record<SeatTypeEditableField, unknown>>) {
  const row: Record<string, unknown> = {};
  for (const [field, column] of Object.entries(EDITABLE_COLUMNS) as [
    SeatTypeEditableField,
    string,
  ][]) {
    if (values[field] !== undefined) row[column] = values[field];
  }
  return row;
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, '\\$&');
}
