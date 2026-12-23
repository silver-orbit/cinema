import type { Logger } from 'pino';
import type { RelayClaim, RelayRepository } from '../model/relay.repository';
import type { PaymentCallbackSender } from './callback.sender';
import { resolveRelayOutcome } from './relay.policy';

const WORKER_CONCURRENCY = 4;
const MAX_CLAIMS_PER_WORKER = 5;

export class RelayService {
  constructor(
    private readonly repository: RelayRepository,
    private readonly sender: PaymentCallbackSender,
    private readonly logger?: Logger,
  ) {}

  async runBatch(): Promise<void> {
    await Promise.all(
      Array.from({ length: WORKER_CONCURRENCY }, async () => {
        for (let i = 0; i < MAX_CLAIMS_PER_WORKER; i++) {
          const claim = await this.repository.claim();
          if (!claim) return;
          await this.deliver(claim);
        }
      }),
    );
  }

  private async deliver(claim: RelayClaim): Promise<void> {
    const delivery = await this.sender.send(claim.event);
    const completion = resolveRelayOutcome(claim.attempt, delivery);
    const persisted = await this.repository.complete(claim, completion);

    if (!persisted) {
      this.logger?.warn(
        { eventId: claim.event.eventId, attempt: claim.attempt },
        'Skipped stale relay completion after lease expiry',
      );
      return;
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
      return;
    }

    if (completion.status === 'relayed' && completion.outcome === 'review') {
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
}
