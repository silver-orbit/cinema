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

export type DeliveryModule = {
  ticketDelivery: TicketDeliveryService;
};

export type DeliveryModuleFactory = {
  requests: TicketEmailRepository;
  wire(deps: DeliveryModuleDeps): DeliveryModule;
};

export function createDeliveryModule(db: Db): DeliveryModuleFactory {
  const requests = new TicketEmailRepository(db);
  return {
    requests,
    wire({ tickets, refundOrders, refunds, mailer }: DeliveryModuleDeps): DeliveryModule {
      return {
        ticketDelivery: new TicketDeliveryService(
          db,
          requests,
          tickets,
          refundOrders,
          refunds,
          mailer,
        ),
      };
    },
  };
}
