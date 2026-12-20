import type { Db } from '@repo/backend/database';
import type { Endpoint } from '@repo/backend/internal-http';
import type { Logger } from 'pino';
import type { Env } from './config';
import { PaymentsController } from './http/payments.controller';
import { paymentsEndpoint } from './http/payments.routes';
import { PaymentsRepository } from './model/payments.repository';
import { createProvider } from './providers';
import { PaymentsService } from './services/payments.service';

export type AppModuleDeps = { db: Db; env: Env; logger: Logger };
export type AppModule = { endpoints: Endpoint[] };
export function createAppModule({ db, env, logger }: AppModuleDeps): AppModule {
  const repository = new PaymentsRepository(db);
  const { gateway, endpoints } = createProvider(env, repository);
  const service = new PaymentsService(repository, gateway, logger);
  return { endpoints: [paymentsEndpoint(new PaymentsController(service)), ...endpoints] };
}
