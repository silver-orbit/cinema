import { RETRY_INTERVAL_MS } from '@/services/emails.policy';
import type { EmailsService } from '@/services/emails.service';
import type { JobDefinition } from '@repo/backend/jobs';

export function createRetryOutboxJob(
  emails: Pick<EmailsService, 'retryDue'>,
  intervalMs = RETRY_INTERVAL_MS,
): JobDefinition {
  return {
    name: 'retry-outbox',
    intervalMs,
    async run() {
      await emails.retryDue();
    },
  };
}
