import { BadRequestException, ConflictException, UnauthorizedException } from '@repo/backend';
import { SuccessResponse } from '@repo/contracts';
import type { Logger } from 'pino';
import type { ReconciliationStatus } from '@/model/provider-events.model';
import { WebhookVerificationError, type PaymentWebhookVerifier } from '@/services/payments.ports';
import type { ProviderEventsService } from '@/services/provider-events.service';

export type WebhookAckDto =
  | {
      received: true;
      kind: 'probe';
    }
  | {
      received: true;
      kind: 'event' | 'duplicate';
      eventId: string;
      reconciliationStatus: ReconciliationStatus;
    };

export class WebhooksController {
  constructor(
    private readonly verifier: PaymentWebhookVerifier,
    private readonly events: ProviderEventsService,
    private readonly logger: Logger,
  ) {}

  async handlePayos(rawBody: unknown): Promise<SuccessResponse<WebhookAckDto>> {
    let verified;
    try {
      verified = this.verifier.verifyWebhook(rawBody);
    } catch (error) {
      if (error instanceof WebhookVerificationError) {
        this.logger.warn(
          { provider: this.verifier.provider, kind: error.kind },
          'Rejected invalid payment webhook',
        );
        if (error.kind === 'invalid_signature') {
          throw new UnauthorizedException({ message: error.message });
        }
        throw new BadRequestException({ message: error.message });
      }
      throw error;
    }

    const result = await this.events.handleVerifiedWebhook(verified);

    if (result.kind === 'probe') {
      return SuccessResponse.of({
        received: true,
        kind: 'probe',
      });
    }

    if (result.kind === 'conflict') {
      throw new ConflictException({
        message: 'Conflicting payload for existing provider event ID',
      });
    }

    return SuccessResponse.of({
      received: true,
      kind: result.kind === 'duplicate' ? 'duplicate' : 'event',
      eventId: result.event.id,
      reconciliationStatus: result.event.reconciliationStatus,
    });
  }
}
