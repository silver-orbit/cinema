import type { Db } from '@repo/backend/database';
import type { Endpoint } from '@repo/backend/internal-http';
import type { Logger } from 'pino';
import type { Env } from './config';
import { PaymentsController } from './http/payments.controller';
import { paymentsEndpoint } from './http/payments.routes';
import { WebhooksController } from './http/webhooks.controller';
import { payosWebhookRoute, type WebhookRoute } from './http/webhooks.routes';
import { PaymentsRepository } from './model/payments.repository';
import { ProviderEventsRepository } from './model/provider-events.repository';
import { createProvider } from './providers';
import { PaymentsService } from './services/payments.service';
import { ProviderEventsService } from './services/provider-events.service';

export type AppModuleDeps = { db: Db; env: Env; logger: Logger };
export type AppModule = {
  endpoints: Endpoint[];
  webhooks: WebhookRoute[];
  eventsService: ProviderEventsService;
};
export function createAppModule({ db, env, logger }: AppModuleDeps): AppModule {
  const repository = new PaymentsRepository(db);
  const eventsRepository = new ProviderEventsRepository(db);
  const { gateway, endpoints, webhookVerifier } = createProvider(env, repository);
  const service = new PaymentsService(repository, gateway, logger);
  const eventsService = new ProviderEventsService(repository, eventsRepository, logger);
  const webhooks = webhookVerifier
    ? [payosWebhookRoute(new WebhooksController(webhookVerifier, eventsService, logger))]
    : [];

  return {
    endpoints: [paymentsEndpoint(new PaymentsController(service)), ...endpoints],
    webhooks,
    eventsService,
  };
}
