import type { OnceAuditWriter, Operator } from '@/modules/audit-logs';
import type {
  CloseReconciliation,
  ReconciliationCase,
  ReconciliationCasesQuery,
  ReconciliationDetailDto,
} from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import type {
  ReconciledOrderContact,
  ReconciledOrders,
  ReconciledOrderSummary,
  ReconciliationClient,
  ReconciliationStaff,
  SettledPaymentOutcome,
} from './reconciliations.ports';

const READ_ONLY = { isolationLevel: 'repeatable read', readOnly: true } as const;

export type AdminReconciliationRow = {
  reconciliation: ReconciliationCase;
  order: ReconciledOrderSummary | null;
};

export type AdminReconciliation = {
  reconciliation: ReconciliationDetailDto;
  order: ReconciledOrderContact | null;
  settledPaymentOutcome: SettledPaymentOutcome | null;
  resolvedBy: string | null;
};

export class AdminReconciliationsService {
  constructor(
    private readonly db: Db,
    private readonly client: ReconciliationClient,
    private readonly orders: ReconciledOrders,
    private readonly staff: ReconciliationStaff,
    private readonly audit: OnceAuditWriter,
  ) {}

  async list(
    query: ReconciliationCasesQuery,
    requestId?: string,
  ): Promise<Page<AdminReconciliationRow>> {
    const page = await this.client.listReconciliations(query, requestId);
    const orderIds = [...new Set(page.items.flatMap((item) => item.orderId ?? []))];
    const orders = orderIds.length
      ? await this.db.transaction((trx) => this.orders.summarizeByIds(trx, orderIds), READ_ONLY)
      : new Map<string, ReconciledOrderSummary>();

    return {
      ...page,
      items: page.items.map((reconciliation) => ({
        reconciliation,
        order: (reconciliation.orderId && orders.get(reconciliation.orderId)) || null,
      })),
    };
  }

  async get(id: string, requestId?: string): Promise<AdminReconciliation> {
    const detail = await this.client.getReconciliation(id, requestId);
    return this.db.transaction((trx) => this.describe(trx, detail), READ_ONLY);
  }

  async close(
    id: string,
    body: CloseReconciliation,
    { actor }: Operator,
  ): Promise<AdminReconciliation> {
    // Payment confirms first. If its answer or this audit is lost, the same request adds it later.
    const closed = await this.client.closeReconciliation(
      id,
      {
        ...body,
        resolvedBy: actor.actorId,
      },
      actor.requestId,
    );

    return this.db.transaction(async (trx) => {
      const described = await this.describe(trx, closed);
      await this.audit.recordOnce(trx, {
        ...actor,
        action: 'reconciliation.close',
        targetType: 'reconciliation',
        targetId: closed.id,
        cinemaId: described.order?.cinemaId ?? null,
        changes: {
          status: ['pending', closed.status],
          resolution: [null, closed.resolution],
        },
      });
      return described;
    });
  }

  private async describe(
    trx: Knex.Transaction,
    reconciliation: ReconciliationDetailDto,
  ): Promise<AdminReconciliation> {
    const order = reconciliation.orderId
      ? ((await this.orders.findContactById(trx, reconciliation.orderId)) ?? null)
      : null;
    const settledPaymentOutcome = reconciliation.paymentId
      ? await this.orders.findSettledOutcome(trx, reconciliation.paymentId)
      : null;
    const names = reconciliation.resolvedBy
      ? await this.staff.names(trx, [reconciliation.resolvedBy])
      : new Map<string, string>();
    const resolvedBy = (reconciliation.resolvedBy && names.get(reconciliation.resolvedBy)) || null;

    return {
      reconciliation,
      order,
      settledPaymentOutcome,
      resolvedBy,
    };
  }
}
