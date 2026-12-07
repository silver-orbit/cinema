import { once } from 'node:events';
import type { Server } from 'node:http';
import type { Logger } from 'pino';

const START_TIMEOUT_MS = 30_000;
const SHUTDOWN_TIMEOUT_MS = 10_000;

export type RunServerOptions = {
  service: string;
  port: number;
  logger: Logger;
  start: () => Promise<void>;
  app: () => { listen(port: number): Server };
  stop: () => Promise<void>;
};

export async function runServer({ service, port, logger, start, app, stop }: RunServerOptions) {
  let startup: Promise<void> | undefined;
  let server: Server | undefined;
  let stopping = false;
  let exitCode: number | undefined;

  const exit = (code: number) => {
    exitCode = Math.max(exitCode ?? 0, code);
    process.exitCode = exitCode;
    setTimeout(() => process.exit(exitCode), 1000).unref();
    logger.flush(() => process.exit(exitCode));
  };
  const fail = (message: string, err: unknown) => {
    logger.fatal({ err }, message);
    exit(1);
  };
  const shutdown = async (code: number) => {
    if (stopping) return;
    stopping = true;
    const deadline = setTimeout(() => {
      logger.fatal('shutdown timed out');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();
    try {
      await startup?.catch(() => undefined);
      if (server?.listening) {
        const listener = server;
        await new Promise<void>((resolve, reject) => {
          listener.close((err) => (err ? reject(err) : resolve()));
        });
      }
      await stop();
      exit(code);
    } catch (err) {
      fail('shutdown failed', err);
    } finally {
      clearTimeout(deadline);
    }
  };

  process.on('unhandledRejection', (err) => fail('unhandled rejection', err));
  process.on('uncaughtException', (err) => fail('uncaught exception', err));
  process.on('SIGTERM', () => void shutdown(0));
  process.on('SIGINT', () => void shutdown(0));

  try {
    startup = withTimeout(start(), START_TIMEOUT_MS);
    await startup;
    if (stopping) return;
    server = app().listen(port);
    await once(server, 'listening');
    if (!stopping) logger.info(`${service} listening on port ${port}`);
  } catch (err) {
    logger.fatal({ err }, `${service} could not start`);
    if (stopping) exit(1);
    else await shutdown(1);
  }
}

async function withTimeout(task: Promise<void>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  try {
    await Promise.race([task, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
