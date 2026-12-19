import { RETRY_INTERVAL_MS, type EmailsService } from '@/modules/emails';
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
