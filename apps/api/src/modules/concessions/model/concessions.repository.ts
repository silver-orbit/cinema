import { LOCK_MODES, type LockMode } from '@/common/lock-mode';
import { toOffset, toOrderBy } from '@/common/requests';
import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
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

export class ConcessionsRepository<T extends Db = Db> {
  constructor(private readonly db: T) {}

  with(trx: Knex.Transaction) {
    return new ConcessionsRepository(trx);
  }

  private byId(id: string) {
    return this.db('concessions').where({ id }).first<Concession | undefined>(columns);
  }

  async findById(id: string) {
    return this.byId(id);
  }

  async lockById(
    this: ConcessionsRepository<Knex.Transaction>,
    id: string,
    mode: LockMode = LOCK_MODES.UPDATE,
  ) {
    const query = this.byId(id);
    return mode === LOCK_MODES.SHARE ? query.forShare() : query.forUpdate();
  }

  /** Price is the selling price at this cinema, including a possible zero override. */
  async findAvailableByCinema(cinemaId: string) {
    return availableConcessions(this.db, cinemaId)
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
        this.db.raw('coalesce(cc.price_override, c.price) as price'),
        'c.status',
        'c.created_at as createdAt',
        'c.updated_at as updatedAt',
      );
  }

  /** Paginated public catalog for an active cinema; returns only active concessions with active offerings. */
  async listAvailableByCinema(
    cinemaId: string,
    query: ListPublicCinemaConcessionsParams,
  ): Promise<Page<PublicCinemaConcession>> {
    const filtered = availableConcessions(this.db, cinemaId);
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
          this.db.raw('coalesce(cc.price_override, c.price) as "effectivePrice"'),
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

  private offeringQuery(cinemaId: string) {
    return this.db('cinema_concessions as cc')
      .join('concessions as c', 'c.id', 'cc.concession_id')
      .where('cc.cinema_id', cinemaId);
  }

  private offeringSelect() {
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
      this.db.raw('coalesce(cc.price_override, c.price) as "effectivePrice"'),
    ];
  }

  async listOfferingsByCinema(
    cinemaId: string,
    query: ListCinemaConcessionsParams,
  ): Promise<Page<CinemaConcessionOffering>> {
    const filtered = this.offeringQuery(cinemaId);
    const { limit, offset } = toOffset(query);

    const [items, total] = await Promise.all([
      filtered
        .clone()
        .select<CinemaConcessionOffering[]>(...this.offeringSelect())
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
  ): Promise<CinemaConcessionOffering | undefined> {
    return this.offeringQuery(cinemaId)
      .where('cc.concession_id', concessionId)
      .first<CinemaConcessionOffering | undefined>(...this.offeringSelect());
  }

  async lockOffering(
    this: ConcessionsRepository<Knex.Transaction>,
    cinemaId: string,
    concessionId: string,
  ): Promise<CinemaConcession | undefined> {
    return this.db('cinema_concessions')
      .where({ cinema_id: cinemaId, concession_id: concessionId })
      .forUpdate()
      .first<CinemaConcession | undefined>(cinemaConcessionColumns);
  }

  async upsertOffering(
    this: ConcessionsRepository<Knex.Transaction>,
    cinemaId: string,
    concessionId: string,
    input: UpsertCinemaConcessionInput,
  ): Promise<CinemaConcession> {
    const [row] = await this.db('cinema_concessions')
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
        updated_at: this.db.fn.now(),
      })
      .returning<CinemaConcession[]>(cinemaConcessionColumns);
    return row!;
  }

  async deleteOffering(
    this: ConcessionsRepository<Knex.Transaction>,
    cinemaId: string,
    concessionId: string,
  ): Promise<void> {
    await this.db('cinema_concessions')
      .where({ cinema_id: cinemaId, concession_id: concessionId })
      .delete();
  }

  async list(query: ListConcessionsParams): Promise<Page<Concession>> {
    const filtered = this.db('concessions');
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

  async create(
    this: ConcessionsRepository<Knex.Transaction>,
    concession: NewConcession,
  ): Promise<Concession> {
    const [row] = await this.db('concessions')
      .insert({ ...toColumns(concession), status: concession.status ?? 'active' })
      .returning<Concession[]>(columns);
    return row!;
  }

  async update(
    this: ConcessionsRepository<Knex.Transaction>,
    id: string,
    changes: ConcessionChanges,
  ): Promise<Concession> {
    const patch = toColumns(changes);
    if (changes.status !== undefined) patch.status = changes.status;
    const [row] = await this.db('concessions')
      .where({ id })
      .update({ ...patch, updated_at: this.db.fn.now() })
      .returning<Concession[]>(columns);
    return row!;
  }

  async delete(this: ConcessionsRepository<Knex.Transaction>, id: string): Promise<void> {
    await this.db('concessions').where({ id }).delete();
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

export function availableConcessions(db: Db, cinemaId: string) {
  return db('concessions as c')
    .join('cinema_concessions as cc', 'cc.concession_id', 'c.id')
    .where({ 'cc.cinema_id': cinemaId, 'cc.active': true, 'c.status': 'active' });
}
