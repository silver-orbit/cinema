import {
  reconciliationCaseSchema,
  reconciliationDetailDtoSchema,
  type CloseReconciliationBody,
  type ReconciliationCase,
  type ReconciliationCasesQuery,
  type ReconciliationDetailDto,
} from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';

type CaseRow = Omit<ReconciliationCase, 'resolvedAt' | 'createdAt'> & {
  resolvedAt: Date | null;
  createdAt: Date;
};

export type ReconciliationDecision = Pick<
  ReconciliationCase,
  'status' | 'resolution' | 'note' | 'resolvedBy'
>;

type DetailRow = CaseRow & {
  occurredAt: Date | null;
  providerRefSuffix: string | null;
};

const CASE_SELECT_COLUMNS = [
  'id',
  'event_id as eventId',
  'payment_id as paymentId',
  'order_id as orderId',
  'reason',
  'expected_amount as expectedAmount',
  'received_amount as receivedAmount',
  'status',
  'resolution',
  'note',
  'resolved_by as resolvedBy',
  'resolved_at as resolvedAt',
  'created_at as createdAt',
] as const;

// The caller decides whether an event needs manual review in the same transaction.
export async function openReconciliation(trx: Knex.Transaction, eventId: string, reason: string) {
  const result = await trx.raw<{ rows: { id: string }[] }>(
    `
    INSERT INTO reconciliations (event_id, payment_id, order_id, reason, expected_amount, received_amount)
    SELECT e.id, e.payment_id, e.order_id, ?, p.amount, e.amount
    FROM provider_events e LEFT JOIN payments p ON p.id = e.payment_id
    WHERE e.id = ?
    ON CONFLICT (event_id) DO NOTHING
    RETURNING id
  `,
    [reason, eventId],
  );
  if (result.rows[0]) return result.rows[0].id;

  // A replay must never reopen a closed case or overwrite its original evidence.
  const existing = await trx('reconciliations')
    .where({ event_id: eventId })
    .first<{ id: string }>('id');
  if (!existing) throw new Error('Missing provider event for reconciliation');
  return existing.id;
}

export class ReconciliationsRepository {
  constructor(private readonly db: Db) {}

  with(db: Db): ReconciliationsRepository {
    return new ReconciliationsRepository(db);
  }

  async transaction<T>(work: (repository: ReconciliationsRepository) => Promise<T>): Promise<T> {
    return this.db.transaction((trx) => work(this.with(trx)));
  }

  async list({ status, orderId, page, limit }: ReconciliationCasesQuery) {
    const query = this.db('reconciliations').where({ status });
    if (orderId) query.where({ order_id: orderId });
    const count = await query.clone().count<{ total: string | number }>('* as total').first();
    const rows = await query
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(limit)
      .offset((page - 1) * limit)
      .select<CaseRow[]>(CASE_SELECT_COLUMNS);

    return {
      items: rows.map(toReconciliationCase),
      page,
      limit,
      total: Number(count?.total ?? 0),
    };
  }

  async findDetailById(id: string): Promise<ReconciliationDetailDto | null> {
    const row = await this.db('reconciliations as r')
      .join('provider_events as e', 'e.id', 'r.event_id')
      .leftJoin('payments as p', 'p.id', 'r.payment_id')
      .where('r.id', id)
      .first<DetailRow>([
        'r.id as id',
        'r.event_id as eventId',
        'r.payment_id as paymentId',
        'r.order_id as orderId',
        'r.reason as reason',
        'r.expected_amount as expectedAmount',
        'r.received_amount as receivedAmount',
        'r.status as status',
        'r.resolution as resolution',
        'r.note as note',
        'r.resolved_by as resolvedBy',
        'r.resolved_at as resolvedAt',
        'r.created_at as createdAt',
        'e.occurred_at as occurredAt',
        this.db.raw(
          `right(coalesce(nullif(btrim(e.provider_ref), ''), nullif(btrim(p.provider_ref), '')), 6) as "providerRefSuffix"`,
        ),
      ]);

    return row ? toReconciliationDetail(row) : null;
  }

  async lockDecision(id: string): Promise<ReconciliationDecision | null> {
    const row = await this.db('reconciliations')
      .where({ id })
      .forUpdate()
      .first<ReconciliationDecision | undefined>([
        'status',
        'resolution',
        'note',
        'resolved_by as resolvedBy',
      ]);
    return row ?? null;
  }

  async markClosed(params: { id: string } & CloseReconciliationBody): Promise<boolean> {
    const updated = await this.db('reconciliations')
      .where({ id: params.id, status: 'pending' })
      .update({
        status: params.status,
        resolution: params.resolution,
        note: params.note,
        resolved_by: params.resolvedBy,
        resolved_at: this.db.raw('GREATEST(clock_timestamp(), created_at)'),
      });
    return updated === 1;
  }
}

function toReconciliationCase(row: CaseRow): ReconciliationCase {
  return reconciliationCaseSchema.parse({
    ...row,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  });
}

function toReconciliationDetail(row: DetailRow): ReconciliationDetailDto {
  return reconciliationDetailDtoSchema.parse({
    ...row,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    occurredAt: row.occurredAt?.toISOString() ?? null,
  });
}
