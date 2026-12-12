import { generateKeyPairSync } from 'node:crypto';
import { createLogger } from '@repo/backend';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadEnv, SERVICE_NAME } from '@/config';
import { createRetryOutboxJob, startScheduler } from '@/jobs';
import { RETRY_INTERVAL_MS } from '@/modules/emails';

const silentLogger = createLogger({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }, SERVICE_NAME);

describe('startScheduler', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs registered jobs periodically and stops cleanly', async () => {
    vi.useFakeTimers();
    const run = vi.fn(async () => undefined);
    const scheduler = startScheduler([{ name: 'sample', intervalMs: 1000, run }], silentLogger);

    await vi.advanceTimersByTimeAsync(3500);
    expect(run).toHaveBeenCalledTimes(3);

    await scheduler.stop();
    await vi.advanceTimersByTimeAsync(3000);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('skips overlapping ticks while the previous run is still in flight and awaits it on stop', async () => {
    vi.useFakeTimers();
    let resolveRun: (() => void) | undefined;
    const run = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRun = resolve;
        }),
    );

    const scheduler = startScheduler([{ name: 'slow-job', intervalMs: 1000, run }], silentLogger);

    // First tick starts `run`, which stays pending.
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(1);

    // Next two ticks arrive while `run` is still active and must be skipped.
    await vi.advanceTimersByTimeAsync(2000);
    expect(run).toHaveBeenCalledTimes(1);

    let stopped = false;
    const stopPromise = scheduler.stop().then(() => {
      stopped = true;
    });

    await Promise.resolve();
    expect(stopped).toBe(false);

    resolveRun?.();
    await stopPromise;
    expect(stopped).toBe(true);
  });

  it('keeps running future ticks after a job throws', async () => {
    vi.useFakeTimers();
    let count = 0;
    const run = vi.fn(async () => {
      count += 1;
      if (count === 1) throw new Error('temporary database timeout');
    });

    const scheduler = startScheduler([{ name: 'flaky-job', intervalMs: 1000, run }], silentLogger);

    await vi.advanceTimersByTimeAsync(2500);
    expect(run).toHaveBeenCalledTimes(2);

    await scheduler.stop();
  });
});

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
