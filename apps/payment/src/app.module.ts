import { historyEndpoints } from './http/history.routes';
import { ReconciliationsController } from './http/reconciliations.controller';
import { reconciliationsEndpoints } from './http/reconciliations.routes';
import { HistoryRepository } from './model/history.repository';
import { ReconciliationsRepository } from './model/reconciliations.repository';
import { RelayRepository } from './model/relay.repository';
import { CoreCallbackSender } from './services/callback.sender';
import { ReconciliationsService } from './services/reconciliations.service';
import { RecoveryService } from './services/recovery.service';
import { RelayService } from './services/relay.service';
import type { JobDefinition } from '@repo/backend/jobs';
import type { Db } from '@repo/backend/database';
import type { Endpoint } from '@repo/backend/internal-http';
import type { Logger } from 'pino';
import { resolveCallbackConfig, type Env } from './config';
import { PaymentsController } from './http/payments.controller';
import { cancelPaymentEndpoint, paymentsEndpoint } from './http/payments.routes';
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
  jobs: JobDefinition[];
};
export function createAppModule({ db, env, logger }: AppModuleDeps): AppModule {
  const repository = new PaymentsRepository(db);
  const eventsRepository = new ProviderEventsRepository(db);
  const eventsService = new ProviderEventsService(repository, eventsRepository, logger);
  const { gateway, endpoints, webhookVerifier } = createProvider(env, repository, eventsService);
  const jobs: JobDefinition[] = [];
  const recovery =
    gateway.provider === 'payos'
      ? new RecoveryService(gateway, repository, eventsService, logger)
      : null;
  if (recovery)
    jobs.push({ name: 'recover-payments', intervalMs: 3000, run: () => recovery.runBatch() });

  const callbackConfig = resolveCallbackConfig(env);
  if (callbackConfig) {
    const relay = new RelayService(
      new RelayRepository(db, callbackConfig.leaseSeconds),
      new CoreCallbackSender(callbackConfig, logger),
      logger,
    );
    jobs.push({
      name: 'relay-payments',
      intervalMs: callbackConfig.intervalMs,
      run: () => relay.runBatch(),
    });
  }
  const service = new PaymentsService(repository, recovery ?? gateway, logger);
  const webhooks = webhookVerifier
    ? [payosWebhookRoute(new WebhooksController(webhookVerifier, eventsService, logger))]
    : [];

  const controller = new PaymentsController(service);
  const reconciliationsController = new ReconciliationsController(
    new ReconciliationsService(new ReconciliationsRepository(db), logger),
  );

  return {
    jobs,
    endpoints: [
      paymentsEndpoint(controller),
      cancelPaymentEndpoint(controller),
      ...historyEndpoints(new HistoryRepository(db)),
      ...reconciliationsEndpoints(reconciliationsController),
      ...endpoints,
    ],
    webhooks,
    eventsService,
  };
}
