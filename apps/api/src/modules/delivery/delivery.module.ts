import type { Db } from '@repo/backend/database';
import { TicketEmailRepository } from './model/ticket-email.repository';
import {
  TicketDeliveryService,
  type DeliveryMailer,
  type RefundMailStateReader,
  type RefundOrderMailReader,
  type TicketMailReader,
} from './services/ticket-delivery.service';

export type DeliveryModuleDeps = {
  tickets: TicketMailReader;
  refundOrders: RefundOrderMailReader;
  refunds: RefundMailStateReader;
  mailer: DeliveryMailer;
};

export function createDeliveryModule(db: Db) {
  const requests = new TicketEmailRepository(db);
  return {
    requests,
    wire({ tickets, refundOrders, refunds, mailer }: DeliveryModuleDeps) {
      return new TicketDeliveryService(db, requests, tickets, refundOrders, refunds, mailer);
    },
  };
}
