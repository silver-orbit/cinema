import type { Db } from '@repo/backend/database';
import type { BookingTicketEmail, SendEmailDto } from '@repo/backend';
import type { Knex } from 'knex';
import type { TicketEmailRepository } from '../model/ticket-email.repository';

export interface TicketMailReader {
  forDelivery(
    trx: Knex.Transaction,
    orderId: string,
  ): Promise<{ to: string; data: BookingTicketEmail } | undefined>;
}
export interface TicketMailer {
  send(input: {
    to: string;
    template: 'booking-ticket';
    idempotencyKey: string;
    data: BookingTicketEmail;
  }): Promise<SendEmailDto | undefined>;
}
const RETRY_SECONDS = [2, 5, 10, 20, 60, 300, 900];
export class TicketDeliveryService {
  constructor(
    private readonly db: Db,
    private readonly requests: TicketEmailRepository,
    private readonly reader: TicketMailReader,
    private readonly mailer: TicketMailer,
  ) {}
  async runBatch() {
    for (let i = 0; i < 10; i++) {
      const claim = await this.requests.claim();
      if (!claim) return;
      const payload = await this.db.transaction(
        (trx) => this.reader.forDelivery(trx, claim.orderId),
        { readOnly: true, isolationLevel: 'repeatable read' },
      );
      const accepted =
        payload &&
        (await this.mailer.send({
          ...payload,
          template: 'booking-ticket',
          idempotencyKey: claim.key,
        }));
      await this.requests.finish(
        claim,
        accepted?.id,
        payload ? RETRY_SECONDS[claim.attempts - 1] : undefined,
      );
    }
  }
}
