import { scopeToCinema, type AuthContext } from '@/common/auth';
import { toOffset, type PageQuery } from '@/common/requests';
import {
  diffChanges,
  type AuditAction,
  type AuditWriter,
  type Operator,
} from '@/modules/audit-logs';
import type { Db } from '@repo/backend/database';
import { maskAccountNumber, type BankAccount, type Page, type RefundStatus } from '@repo/contracts';
import type { Knex } from 'knex';
import type { Refund, RefundListFilter } from '../model/refunds.model';
import type { RefundsRepository } from '../model/refunds.repository';
import { RefundException } from '../refunds.errors';
import { refundMail } from './refund-mail';
import type {
  OrderTransferNotes,
  RefundedOrder,
  RefundedOrders,
  RefundMailQueue,
  RefundStaff,
} from './refunds.ports';
import { matchesTransferNote } from './transfer-note.policy';

const READ_ONLY = { isolationLevel: 'repeatable read', readOnly: true } as const;

export type StaffRefundRow = { refund: Refund; order: RefundedOrder };
/** `processedBy` is the full name of the staff member who sent the money. */
export type StaffRefund = StaffRefundRow & { processedBy: string | null };
export type StaffRefundQuery = PageQuery &
  Omit<RefundListFilter, 'orderId'> & { bookingCode?: string };
/** The account the staff member sent the money to, as their page showed it. */
export type SentTo = { bankBin: string; accountNumberLast4: string };
export type CompleteRefund = { sentTo: SentTo; transactionRef: string; note: string | null };

/** Cinema staff send the money themselves and record the result here. */
export class StaffRefundsService {
  constructor(
    private readonly db: Db,
    private readonly refunds: RefundsRepository,
    private readonly orders: RefundedOrders,
    private readonly staff: RefundStaff,
    private readonly transferNotes: OrderTransferNotes,
    private readonly mail: RefundMailQueue,
    private readonly audit: AuditWriter,
  ) {}

  list(
    { page, limit, bookingCode, ...filter }: StaffRefundQuery,
    auth: AuthContext,
  ): Promise<Page<StaffRefundRow>> {
    return this.db.transaction(async (trx) => {
      const orderId = bookingCode && (await this.orders.idByBookingCode(trx, bookingCode));
      if (bookingCode && !orderId) return { items: [], page, limit, total: 0 };
      const { rows, total } = await this.refunds.list(
        trx,
        scopeToCinema(auth),
        { ...filter, orderId },
        toOffset({ page, limit }),
      );
      const orders = await this.orders.describe(
        trx,
        rows.map((refund) => refund.orderId),
      );
      const items = rows.map((refund) => ({ refund, order: orders.get(refund.orderId)! }));
      return { items, page, limit, total };
    }, READ_ONLY);
  }

  get(id: string, auth: AuthContext): Promise<StaffRefund> {
    return this.db.transaction(
      async (trx) => this.describe(trx, await this.find(trx, id, auth)),
      READ_ONLY,
    );
  }

  /**
   * The row lock lets only one of two staff members record the transfer. The account may have
   * changed since the page was opened, so it is compared under the same lock.
   */
  complete(
    id: string,
    { sentTo, transactionRef, note }: CompleteRefund,
    operator: Operator,
  ): Promise<StaffRefund> {
    return this.change(id, 'requested', 'refund.complete', operator, async (trx, { account }) => {
      if (!account || !isSentTo(account, sentTo))
        throw new RefundException(
          'REFUND.ACCOUNT_CHANGED',
          'The customer entered another account after this page was opened',
        );
      const refund = await this.refunds.complete(trx, id, {
        transactionRef,
        note,
        processedBy: operator.actor.actorId,
      });
      await this.mail.enqueueRefund(
        trx,
        refundMail(refund, 'refund-completed', { transactionRef }),
      );
      return refund;
    });
  }

  /** Sends the refund back to the customer, who reads the reason and enters another account. */
  reportWrongAccount(id: string, reason: string, operator: Operator): Promise<StaffRefund> {
    return this.change(id, 'requested', 'refund.fail', operator, async (trx, { account }) => {
      // The reason goes to the audit log and the mail, which never hold the full number.
      const safe = account ? hideAccountNumber(reason, account.accountNumber) : reason;
      const refund = await this.refunds.reportWrongAccount(trx, id, safe);
      await this.mail.enqueueRefund(trx, refundMail(refund, 'refund-account-needed'));
      return refund;
    });
  }

  /**
   * Enters an account for a customer who proves the payment with the transfer note on their bank
   * receipt. Payment is asked before any lock is taken; the status is checked again under the lock.
   */
  async enterAccount(
    id: string,
    { transferNote, account }: { transferNote: string; account: BankAccount },
    operator: Operator,
  ): Promise<StaffRefund> {
    const waiting = await this.db.transaction(
      (trx) => this.find(trx, id, operator.auth),
      READ_ONLY,
    );
    requireStatus(waiting, 'awaiting_account');
    const expected = await this.transferNotes.transferNotes(
      waiting.orderId,
      operator.actor.requestId,
    );
    if (!matchesTransferNote(transferNote, expected))
      throw new RefundException(
        'REFUND.TRANSFER_NOTE_MISMATCH',
        'The transfer note does not match a payment of this order',
      );
    return this.change(id, 'awaiting_account', 'refund.account_change', operator, async (trx) => {
      const refund = await this.refunds.submitAccount(trx, id, account);
      await this.mail.enqueueRefund(trx, refundMail(refund, 'refund-requested'));
      return refund;
    });
  }

  /** Locks the refund, checks its status, then changes, mails and audits it, all or nothing. */
  private change(
    id: string,
    from: RefundStatus,
    action: AuditAction,
    { auth, actor }: Operator,
    apply: (trx: Knex.Transaction, current: Refund) => Promise<Refund>,
  ): Promise<StaffRefund> {
    return this.db.transaction(async (trx) => {
      const before = await this.find(trx, id, auth, { lock: true });
      requireStatus(before, from);
      const after = await apply(trx, before);
      await this.audit.record(trx, {
        ...actor,
        action,
        targetType: 'refund',
        targetId: id,
        cinemaId: after.cinemaId,
        changes: diffChanges(auditFacts(before), auditFacts(after), AUDITED),
        reason: action === 'refund.fail' ? (after.accountIssue ?? undefined) : undefined,
      });
      return this.describe(trx, after);
    });
  }

  /** Another cinema's refund is the same 404 as a missing one. */
  private async find(trx: Knex.Transaction, id: string, auth: AuthContext, options = {}) {
    const refund = await this.refunds.findForStaff(trx, id, scopeToCinema(auth), options);
    if (!refund) throw new RefundException('REFUND.NOT_FOUND', 'Refund not found');
    return refund;
  }

  private async describe(trx: Knex.Transaction, refund: Refund): Promise<StaffRefund> {
    const order = (await this.orders.describe(trx, [refund.orderId])).get(refund.orderId);
    if (!order) throw new Error('Refund order is missing');
    const { processedBy } = refund;
    const names = await this.staff.names(trx, processedBy ? [processedBy] : []);
    return { refund, order, processedBy: (processedBy && names.get(processedBy)) || null };
  }
}

const AUDITED = ['status', 'bankBin', 'accountNumberMasked', 'transactionRef'] as const;

function auditFacts({ status, account, transactionRef }: Refund) {
  return {
    status,
    bankBin: account?.bankBin ?? null,
    accountNumberMasked: account && maskAccountNumber(account.accountNumber),
    transactionRef,
  };
}

function isSentTo({ bankBin, accountNumber }: BankAccount, sentTo: SentTo) {
  return bankBin === sentTo.bankBin && accountNumber.slice(-4) === sentTo.accountNumberLast4;
}

/** Finds the number in any letter case, and with spaces, dots or dashes between its digits. */
function hideAccountNumber(text: string, accountNumber: string) {
  const typed = new RegExp([...accountNumber].join('[^\\p{L}\\p{N}]*'), 'giu');
  return text.replace(typed, maskAccountNumber(accountNumber));
}

function requireStatus(refund: Refund, status: RefundStatus) {
  if (refund.status === status) return;
  throw new RefundException(
    'REFUND.INVALID_STATUS',
    status === 'requested'
      ? 'This refund is not waiting for a transfer'
      : 'This refund is not waiting for an account',
  );
}
