import type { Logger } from 'pino';

export type JobDefinition = {
  name: string;
  intervalMs: number;
  run: () => Promise<void>;
};

export type Scheduler = {
  stop: () => Promise<void>;
};

/**
 * Runs background jobs on `setInterval`, skipping overlapping ticks when a previous run is still
 * active and waiting for in-flight runs to settle on `stop()`.
 */
export function startScheduler(jobs: readonly JobDefinition[], logger: Logger): Scheduler {
  let stopped = false;
  const timers: ReturnType<typeof setInterval>[] = [];
  const inFlight = new Map<string, Promise<void>>();

  for (const job of jobs) {
    const timer = setInterval(() => {
      if (stopped || inFlight.has(job.name)) return;

      const execution = (async () => {
        try {
          await job.run();
        } catch (err) {
          logger.error({ err, job: job.name }, 'background job failed');
        } finally {
          inFlight.delete(job.name);
        }
      })();

      inFlight.set(job.name, execution);
    }, job.intervalMs);

    timer.unref?.();
    timers.push(timer);
  }

  return {
    async stop() {
      stopped = true;
      for (const timer of timers) {
        clearInterval(timer);
      }
      if (inFlight.size > 0) {
        await Promise.allSettled(inFlight.values());
      }
    },
  };
}
