import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import { toOffset, toOrderBy } from '@/common/requests';
import type {
  CinemaConcession,
  CinemaConcessionOffering,
  Concession,
  ConcessionChanges,
  ConcessionEditableField,
  ConcessionSortField,
  ListCinemaConcessionsParams,
  ListConcessionsParams,
  ListPublicCinemaConcessionsParams,
  NewConcession,
  PublicCinemaConcession,
  UpsertCinemaConcessionInput,
} from './concessions.model';

const columns = [
  'id',
  'code',
  'type',
  'name',
  'description',
  'image_url as imageUrl',
  'price',
  'status',
  'created_at as createdAt',
  'updated_at as updatedAt',
];

const cinemaConcessionColumns = [
  'cinema_id as cinemaId',
  'concession_id as concessionId',
  'active',
  'price_override as priceOverride',
  'created_at as createdAt',
  'updated_at as updatedAt',
];

/** The only catalog columns a request can write directly. */
const EDITABLE_COLUMNS: Record<ConcessionEditableField, string> = {
  code: 'code',
  type: 'type',
  name: 'name',
  description: 'description',
  imageUrl: 'image_url',
  price: 'price',
};

const SORT_COLUMNS: Record<ConcessionSortField, string> = {
  createdAt: 'created_at',
  code: 'code',
  name: 'name',
  price: 'price',
};

export class ConcessionsRepository {
  constructor(private readonly db: Db) {}

  private byId(id: string, db: Db) {
    return db('concessions').where({ id }).first<Concession | undefined>(columns);
  }

  async findById(id: string, db: Db = this.db) {
    return this.byId(id, db);
  }

  async lockById(trx: Knex.Transaction, id: string, mode: 'share' | 'update' = 'update') {
    const query = this.byId(id, trx);
    return mode === 'share' ? query.forShare() : query.forUpdate();
  }

  /** Price is the selling price at this cinema, including a possible zero override. */
  async findAvailableByCinema(cinemaId: string, db: Db = this.db) {
    return db('concessions as c')
      .join('cinema_concessions as cc', 'cc.concession_id', 'c.id')
      .where({ 'cc.cinema_id': cinemaId, 'cc.active': true, 'c.status': 'active' })
      .orderBy([
        { column: 'c.code', order: 'asc' },
        { column: 'c.id', order: 'asc' },
      ])
      .select<Concession[]>(
        'c.id',
        'c.code',
        'c.name',
        'c.type',
        'c.description',
        'c.image_url as imageUrl',
        db.raw('coalesce(cc.price_override, c.price) as price'),
        'c.status',
        'c.created_at as createdAt',
        'c.updated_at as updatedAt',
      );
  }

  /** Paginated public catalog for an active cinema; returns only active concessions with active offerings. */
  async listAvailableByCinema(
    cinemaId: string,
    query: ListPublicCinemaConcessionsParams,
    db: Db = this.db,
  ): Promise<Page<PublicCinemaConcession>> {
    const filtered = db('concessions as c')
      .join('cinema_concessions as cc', 'cc.concession_id', 'c.id')
      .where({ 'cc.cinema_id': cinemaId, 'cc.active': true, 'c.status': 'active' });
    if (query.type) filtered.where('c.type', query.type);
    const { limit, offset } = toOffset(query);

    const [items, total] = await Promise.all([
      filtered
        .clone()
        .select<PublicCinemaConcession[]>(
          'c.id',
          'c.code',
          'c.name',
          'c.type',
          'c.description',
          'c.image_url as imageUrl',
          db.raw('coalesce(cc.price_override, c.price) as "effectivePrice"'),
        )
        .orderBy([
          { column: 'c.code', order: 'asc' },
          { column: 'c.id', order: 'asc' },
        ])
        .limit(limit)
        .offset(offset),
      filtered.clone().count<{ count: string }>({ count: '*' }).first(),
    ]);
    return { items, page: query.page, limit: query.limit, total: Number(total?.count ?? 0) };
  }

  private offeringQuery(cinemaId: string, db: Db) {
    return db('cinema_concessions as cc')
      .join('concessions as c', 'c.id', 'cc.concession_id')
      .where('cc.cinema_id', cinemaId);
  }

  private offeringSelect(db: Db) {
    return [
      'cc.cinema_id as cinemaId',
      'cc.concession_id as concessionId',
      'cc.active',
      'cc.price_override as priceOverride',
      'cc.created_at as createdAt',
      'cc.updated_at as updatedAt',
      'c.code',
      'c.name',
      'c.type',
      'c.description',
      'c.image_url as imageUrl',
      'c.price as catalogPrice',
      'c.status as concessionStatus',
      db.raw('coalesce(cc.price_override, c.price) as "effectivePrice"'),
    ];
  }

  async listOfferingsByCinema(
    cinemaId: string,
    query: ListCinemaConcessionsParams,
    db: Db = this.db,
  ): Promise<Page<CinemaConcessionOffering>> {
    const filtered = this.offeringQuery(cinemaId, db);
    const { limit, offset } = toOffset(query);

    const [items, total] = await Promise.all([
      filtered
        .clone()
        .select<CinemaConcessionOffering[]>(...this.offeringSelect(db))
        .orderBy([
          { column: 'c.code', order: 'asc' },
          { column: 'c.id', order: 'asc' },
        ])
        .limit(limit)
        .offset(offset),
      filtered.clone().count<{ count: string }>({ count: '*' }).first(),
    ]);
    return { items, page: query.page, limit: query.limit, total: Number(total?.count ?? 0) };
  }

  async findOffering(
    cinemaId: string,
    concessionId: string,
    db: Db = this.db,
  ): Promise<CinemaConcessionOffering | undefined> {
    return this.offeringQuery(cinemaId, db)
      .where('cc.concession_id', concessionId)
      .first<CinemaConcessionOffering | undefined>(...this.offeringSelect(db));
  }

  async lockOffering(
    trx: Knex.Transaction,
    cinemaId: string,
    concessionId: string,
  ): Promise<CinemaConcession | undefined> {
    return trx('cinema_concessions')
      .where({ cinema_id: cinemaId, concession_id: concessionId })
      .forUpdate()
      .first<CinemaConcession | undefined>(cinemaConcessionColumns);
  }

  async upsertOffering(
    trx: Knex.Transaction,
    cinemaId: string,
    concessionId: string,
    input: UpsertCinemaConcessionInput,
  ): Promise<CinemaConcession> {
    const [row] = await trx('cinema_concessions')
      .insert({
        cinema_id: cinemaId,
        concession_id: concessionId,
        active: input.active,
        price_override: input.priceOverride,
      })
      .onConflict(['cinema_id', 'concession_id'])
      .merge({
        active: input.active,
        price_override: input.priceOverride,
        updated_at: trx.fn.now(),
      })
      .returning<CinemaConcession[]>(cinemaConcessionColumns);
    return row!;
  }

  async deleteOffering(
    trx: Knex.Transaction,
    cinemaId: string,
    concessionId: string,
  ): Promise<void> {
    await trx('cinema_concessions')
      .where({ cinema_id: cinemaId, concession_id: concessionId })
      .delete();
  }

  async list(query: ListConcessionsParams, db: Db = this.db): Promise<Page<Concession>> {
    const filtered = db('concessions');
    if (query.q) {
      const pattern = `%${escapeLike(query.q)}%`;
      filtered.where((w) => w.whereILike('code', pattern).orWhereILike('name', pattern));
    }
    if (query.type) filtered.where('type', query.type);
    if (query.status) filtered.where('status', query.status);
    const { limit, offset } = toOffset(query);

    const [items, total] = await Promise.all([
      filtered
        .clone()
        .select<Concession[]>(columns)
        // `id` last keeps paging stable across ties.
        .orderBy([...toOrderBy(query.sort, SORT_COLUMNS), { column: 'id', order: 'asc' }])
        .limit(limit)
        .offset(offset),
      filtered.clone().count<{ count: string }>({ count: '*' }).first(),
    ]);
    return { items, page: query.page, limit: query.limit, total: Number(total?.count ?? 0) };
  }

  async create(trx: Knex.Transaction, concession: NewConcession): Promise<Concession> {
    const [row] = await trx('concessions')
      .insert({ ...toColumns(concession), status: concession.status ?? 'active' })
      .returning<Concession[]>(columns);
    return row!;
  }

  async update(trx: Knex.Transaction, id: string, changes: ConcessionChanges): Promise<Concession> {
    const patch = toColumns(changes);
    if (changes.status !== undefined) patch.status = changes.status;
    const [row] = await trx('concessions')
      .where({ id })
      .update({ ...patch, updated_at: trx.fn.now() })
      .returning<Concession[]>(columns);
    return row!;
  }

  async delete(trx: Knex.Transaction, id: string): Promise<void> {
    await trx('concessions').where({ id }).delete();
  }
}

function toColumns(values: Partial<Record<ConcessionEditableField, unknown>>) {
  const row: Record<string, unknown> = {};
  for (const [field, column] of Object.entries(EDITABLE_COLUMNS) as [
    ConcessionEditableField,
    string,
  ][]) {
    if (values[field] !== undefined) row[column] = values[field];
  }
  return row;
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, '\\$&');
}
