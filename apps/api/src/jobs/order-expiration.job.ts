import type { JobDefinition } from '@repo/backend/jobs';
import type { Logger } from 'pino';
import type { AppConfig } from '@/config';
import type { OrderExpirationService } from '@/modules/orders';

export function createOrderExpirationJob(
  service: Pick<OrderExpirationService, 'runBatch'>,
  config: AppConfig['expiration'],
  logger: Logger,
): JobDefinition {
  return {
    name: 'expire-orders',
    intervalMs: config.intervalMs,
    async run() {
      const start = Date.now();
      const result = await service.runBatch(config.batchSize, (showtimeId, err) => {
        logger.error({ err, showtimeId }, 'Failed to expire orders for showtime');
      });
      if (!result.candidates) return;
      const fields = { ...result, durationMs: Date.now() - start };
      if (result.failed) logger.error(fields, 'Order expiration batch partially failed');
      else logger.info(fields, 'Order expiration batch completed');
    },
  };
}
