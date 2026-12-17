import type { Db } from '@repo/backend/database';
import type { Logger } from 'pino';
import type { PayosGateway } from '@/payos';
import { PaymentsController } from './http/payments.controller';
import { PaymentsRepository } from './model/payments.repository';
import { PaymentsService, type PaymentsCheckoutConfig } from './services/payments.service';

export type PaymentsModuleDeps = {
  db: Db;
  gateway: PayosGateway;
  config: PaymentsCheckoutConfig;
  logger: Logger;
};

export function createPaymentsModule({ db, gateway, config, logger }: PaymentsModuleDeps) {
  const repository = new PaymentsRepository(db);
  const service = new PaymentsService(repository, gateway, config, logger);
  const controller = new PaymentsController(service);

  return { repository, service, controller };
}
