import { historyEndpoints } from './http/history.routes';
import { HistoryRepository } from './model/history.repository';
import { RelayRepository } from './model/relay.repository';
import { CoreCallbackSender } from './services/callback.sender';
import { RecoveryService } from './services/recovery.service';
import { RelayService } from './services/relay.service';
import type { JobDefinition } from '@repo/backend/jobs';
import type { Db } from '@repo/backend/database';
import type { Endpoint } from '@repo/backend/internal-http';
import type { Logger } from 'pino';
import { resolveCallbackConfig, type Env } from './config';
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
  relay: RelayService | null;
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
  const relay = callbackConfig
    ? new RelayService(
        new RelayRepository(db, callbackConfig.leaseSeconds),
        new CoreCallbackSender(callbackConfig, logger),
        logger,
        {
          concurrency: callbackConfig.workerConcurrency,
          maxClaimsPerWorker: callbackConfig.maxClaimsPerWorker,
        },
      )
    : null;
  if (relay && callbackConfig) {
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

  return {
    jobs,
    relay,
    endpoints: [
      paymentsEndpoint(new PaymentsController(service)),
      ...historyEndpoints(new HistoryRepository(db)),
      ...endpoints,
    ],
    webhooks,
    eventsService,
  };
}
