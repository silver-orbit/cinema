import type { Db } from '@repo/backend/database';
import { TicketEmailRepository } from './model/ticket-email.repository';
import {
  TicketDeliveryService,
  type TicketMailer,
  type TicketMailReader,
} from './services/ticket-delivery.service';

export function createDeliveryModule(db: Db) {
  const requests = new TicketEmailRepository(db);
  return {
    requests,
    wire(reader: TicketMailReader, mailer: TicketMailer) {
      return new TicketDeliveryService(db, requests, reader, mailer);
    },
  };
}
