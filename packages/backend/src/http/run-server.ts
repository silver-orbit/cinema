import type { Server } from 'node:http';
import type { Logger } from 'pino';

const START_TIMEOUT_MS = 30_000;
const SHUTDOWN_TIMEOUT_MS = 10_000;

export type RunServerOptions = {
  service: string;
  port: number;
  logger: Logger;
  /** `select 1`, Redis connect… Throws or takes over 30 seconds: exit 1. */
  start: () => Promise<void>;
  app: () => { listen(port: number): Server };
  stop: () => Promise<void>;
};

/** Owns the process: fatal errors exit 1, SIGTERM/SIGINT stop gracefully within 10 seconds. */
export async function runServer({ service, port, logger, start, app, stop }: RunServerOptions) {
  let exiting = false;
  const exit = (code: number) => {
    if (exiting) return;
    exiting = true;
    // Exit even if flushing the log hangs.
    setTimeout(() => process.exit(code), 1000).unref();
    logger.flush(() => process.exit(code));
  };
  const fail = (message: string, err?: unknown) => {
    logger.fatal({ err }, message);
    exit(1);
  };

  let server: Server | undefined;
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    setTimeout(() => fail('shutdown timed out'), SHUTDOWN_TIMEOUT_MS).unref();
    try {
      await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
      await stop();
      exit(0);
    } catch (err) {
      fail('shutdown failed', err);
    }
  };

  process.on('unhandledRejection', (err) => fail('unhandled rejection', err));
  process.on('uncaughtException', (err) => fail('uncaught exception', err));
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());

  try {
    await withTimeout(start(), START_TIMEOUT_MS);
    const listener = app().listen(port);
    server = listener;
    await new Promise((resolve, reject) => {
      listener.once('listening', resolve).once('error', reject);
    });
  } catch (err) {
    logger.fatal({ err }, `${service} could not start`);
    await withTimeout(stop(), SHUTDOWN_TIMEOUT_MS).catch(() => undefined);
    exit(1);
    return;
  }
  logger.info(`${service} listening on port ${port}`);
}

function withTimeout(task: Promise<void>, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
    task.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}
