import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { loadEnv } from '@/config';
import { createRetryOutboxJob } from '@/jobs/retry-outbox.job';
import { RETRY_INTERVAL_MS } from '@/services/emails.policy';

describe('createRetryOutboxJob & JOBS_ENABLED env', () => {
  it('delegates retry-outbox job execution to EmailsService.retryDue', async () => {
    const retryDue = vi.fn(async () => 2);
    const job = createRetryOutboxJob({ retryDue });

    expect(job.name).toBe('retry-outbox');
    expect(job.intervalMs).toBe(RETRY_INTERVAL_MS);

    await job.run();
    expect(retryDue).toHaveBeenCalledTimes(1);
  });

  it('defaults JOBS_ENABLED to true and allows disabling it via env', () => {
    const publicKey = generateKeyPairSync('ed25519')
      .publicKey.export({ type: 'spki', format: 'der' })
      .toString('base64');
    const baseEnv = {
      DATABASE_URL: 'postgres://notification:notification@localhost:5432/cinema',
      API_SERVICE_PUBLIC_KEY: publicKey,
    };

    expect(loadEnv(baseEnv).JOBS_ENABLED).toBe(true);
    expect(loadEnv({ ...baseEnv, JOBS_ENABLED: 'false' }).JOBS_ENABLED).toBe(false);
  });
});
