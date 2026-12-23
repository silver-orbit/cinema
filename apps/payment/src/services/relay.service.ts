import type { Logger } from 'pino';
import type { RelayRepository } from '../model/relay.repository';
import type { PaymentCallbackSender } from './callback.sender';
import { resolveRelayOutcome } from './relay.policy';

export type RelayWorkerOptions = {
  readonly concurrency?: number;
  readonly maxClaimsPerWorker?: number;
};

const DEFAULT_CONCURRENCY = 4;
const DEFAULT_MAX_CLAIMS_PER_WORKER = 5;

export class RelayService {
  private readonly concurrency: number;
  private readonly maxClaimsPerWorker: number;

  constructor(
    private readonly repository: RelayRepository,
    private readonly sender: PaymentCallbackSender,
    private readonly logger?: Logger,
    options: RelayWorkerOptions = {},
  ) {
    this.concurrency = options.concurrency ?? DEFAULT_CONCURRENCY;
    this.maxClaimsPerWorker = options.maxClaimsPerWorker ?? DEFAULT_MAX_CLAIMS_PER_WORKER;
  }

  async runBatch(): Promise<void> {
    await Promise.all(
      Array.from({ length: this.concurrency }, async () => {
        for (let i = 0; i < this.maxClaimsPerWorker; i++) {
          const claim = await this.repository.claim();
          if (!claim) return;

          const delivery = await this.sender.send(claim.event);
          const completion = resolveRelayOutcome(claim.attempt, delivery);
          const persisted = await this.repository.complete(claim, completion);

          if (!persisted) {
            this.logger?.warn(
              { eventId: claim.event.eventId, attempt: claim.attempt },
              'Skipped stale relay completion after lease expiry',
            );
            continue;
          }

          if (completion.status === 'failed') {
            this.logger?.warn(
              {
                eventId: claim.event.eventId,
                paymentId: claim.event.paymentId,
                orderId: claim.event.orderId,
                attempt: claim.attempt,
                error: completion.lastError,
              },
              'Payment callback delivery halted for reconciliation',
            );
          } else if (completion.status === 'relayed' && completion.outcome === 'review') {
            this.logger?.warn(
              {
                eventId: claim.event.eventId,
                paymentId: claim.event.paymentId,
                orderId: claim.event.orderId,
              },
              'Core requested manual review for payment callback',
            );
          }
        }
      }),
    );
  }
}
