import type { BookingTicketEmail, SendEmailBody, SendEmailDto } from '@repo/backend';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type {
  EmailClaim,
  RefundEmailClaim,
  TicketEmailRepository,
} from '../model/ticket-email.repository';

export interface TicketMailReader {
  forDelivery(
    trx: Knex.Transaction,
    orderId: string,
  ): Promise<{ to: string; data: BookingTicketEmail } | undefined>;
}

export type RefundOrderMail = {
  to: string;
  bookingCode: string;
  screening: BookingTicketEmail['screening'];
};

export interface RefundOrderMailReader {
  forRefundMail(trx: Knex.Transaction, orderId: string): Promise<RefundOrderMail | undefined>;
}

export interface RefundMailStateReader {
  isAwaitingAccount(trx: Knex.Transaction, refundId: string): Promise<boolean>;
}

export type DeliveryEmailInput = Extract<
  SendEmailBody,
  {
    template: 'booking-ticket' | 'refund-requested' | 'refund-completed' | 'refund-account-needed';
  }
>;

export interface DeliveryMailer {
  send(input: DeliveryEmailInput): Promise<SendEmailDto | undefined>;
}
export type TicketMailer = DeliveryMailer;

type PreparedEmail =
  { kind: 'ready'; email: DeliveryEmailInput } | { kind: 'drop'; reason: string };

const RETRY_SECONDS = [2, 5, 10, 20, 60, 300, 900];
const READ_ONLY = { readOnly: true, isolationLevel: 'repeatable read' } as const;

export class TicketDeliveryService {
  constructor(
    private readonly db: Db,
    private readonly requests: TicketEmailRepository,
    private readonly tickets: TicketMailReader,
    private readonly refundOrders: RefundOrderMailReader,
    private readonly refunds: RefundMailStateReader,
    private readonly mailer: DeliveryMailer,
  ) {}

  async runBatch() {
    for (let i = 0; i < 10; i++) {
      const claim = await this.requests.claim();
      if (!claim) return;
      const prepared = await this.db.transaction((trx) => this.prepare(trx, claim), READ_ONLY);
      if (prepared.kind === 'drop') {
        await this.requests.finish(claim, undefined, undefined, prepared.reason);
        continue;
      }
      const accepted = await this.mailer.send(prepared.email).catch(() => undefined);
      await this.requests.finish(claim, accepted?.id, RETRY_SECONDS[claim.attempts - 1]);
    }
  }

  private async prepare(trx: Knex.Transaction, claim: EmailClaim): Promise<PreparedEmail> {
    if (
      claim.kind === 'refund-requested' ||
      claim.kind === 'refund-completed' ||
      claim.kind === 'refund-account-needed'
    ) {
      return this.prepareRefund(trx, claim);
    }
    const payload = await this.tickets.forDelivery(trx, claim.orderId);
    if (!payload) return { kind: 'drop', reason: 'delivery_unconfirmed' };
    return {
      kind: 'ready',
      email: {
        ...payload,
        template: 'booking-ticket',
        idempotencyKey: claim.key,
      },
    };
  }

  private async prepareRefund(
    trx: Knex.Transaction,
    claim: RefundEmailClaim,
  ): Promise<PreparedEmail> {
    if (claim.kind === 'refund-account-needed') {
      const waiting = await this.refunds.isAwaitingAccount(trx, claim.refundId);
      if (!waiting) return { kind: 'drop', reason: 'refund_not_awaiting_account' };
    }

    const order = await this.refundOrders.forRefundMail(trx, claim.orderId);
    if (!order) return { kind: 'drop', reason: 'delivery_unconfirmed' };

    if (claim.kind === 'refund-requested') {
      if (!claim.data.accountNumberMasked) return { kind: 'drop', reason: 'delivery_unconfirmed' };
      return {
        kind: 'ready',
        email: {
          to: order.to,
          template: 'refund-requested',
          idempotencyKey: claim.key,
          data: {
            bookingCode: order.bookingCode,
            screening: order.screening,
            amount: claim.data.amount,
            percent: claim.data.percent,
            accountNumberMasked: claim.data.accountNumberMasked,
          },
        },
      };
    }

    if (claim.kind === 'refund-completed') {
      if (!claim.data.accountNumberMasked || !claim.data.transactionRef) {
        return { kind: 'drop', reason: 'delivery_unconfirmed' };
      }
      return {
        kind: 'ready',
        email: {
          to: order.to,
          template: 'refund-completed',
          idempotencyKey: claim.key,
          data: {
            bookingCode: order.bookingCode,
            amount: claim.data.amount,
            transactionRef: claim.data.transactionRef,
            accountNumberMasked: claim.data.accountNumberMasked,
          },
        },
      };
    }

    return {
      kind: 'ready',
      email: {
        to: order.to,
        template: 'refund-account-needed',
        idempotencyKey: claim.key,
        data: {
          bookingCode: order.bookingCode,
          amount: claim.data.amount,
          reason: claim.data.reason,
          latePaymentReason: claim.data.latePaymentReason,
        },
      },
    };
  }
}
