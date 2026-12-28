import type {
  CloseReconciliationBody,
  ReconciliationCase,
  ReconciliationCasesQuery,
  ReconciliationDetailDto,
} from '@repo/backend';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';

export const SETTLED_PAYMENT_OUTCOMES = ['applied', 'refund_pending'] as const;
export type SettledPaymentOutcome = (typeof SETTLED_PAYMENT_OUTCOMES)[number];

export type ReconciledOrderSummary = {
  orderId: string;
  cinemaId: string;
  bookingCode: string;
  cinemaName: string;
};

export type ReconciledOrderContact = ReconciledOrderSummary & {
  customerName: string;
  customerEmail: string;
};

/** Orders and settled payment-event lookups for reconciliation review. Implemented by Orders. */
export interface ReconciledOrders {
  summarizeByIds(
    trx: Knex.Transaction,
    orderIds: readonly string[],
  ): Promise<Map<string, ReconciledOrderSummary>>;
  findContactById(
    trx: Knex.Transaction,
    orderId: string,
  ): Promise<ReconciledOrderContact | undefined>;
  findSettledOutcome(
    trx: Knex.Transaction,
    paymentId: string,
  ): Promise<SettledPaymentOutcome | null>;
}

/** Full names of admins who closed reconciliation cases. Implemented by Users. */
export interface ReconciliationStaff {
  names(trx: Knex.Transaction, userIds: readonly string[]): Promise<Map<string, string>>;
}

/** Internal Payment reconciliation endpoints. Implemented by PaymentClient. */
export interface ReconciliationClient {
  listReconciliations(
    query: ReconciliationCasesQuery,
    requestId?: string,
  ): Promise<Page<ReconciliationCase>>;
  getReconciliation(id: string, requestId?: string): Promise<ReconciliationDetailDto>;
  closeReconciliation(
    id: string,
    body: CloseReconciliationBody,
    requestId?: string,
  ): Promise<ReconciliationDetailDto>;
}
