import type { LanguageModelUsage } from 'ai';
import type { Logger } from 'pino';
import { describeError } from './describe-error';

/** Writes one log line per question: how it went, never what was said. */
export class RunTrace {
  private readonly startedAt = performance.now();
  private firstTextMs: number | undefined;

  constructor(private readonly logger: Logger) {}

  onText(): void {
    this.firstTextMs ??= this.elapsed();
  }

  completed(usage: LanguageModelUsage): void {
    this.logger.info(
      {
        inputTokens: usage.inputTokens,
        cachedTokens: usage.inputTokenDetails.cacheReadTokens,
        outputTokens: usage.outputTokens,
        firstTextMs: this.firstTextMs,
        totalMs: this.elapsed(),
      },
      'chat completed',
    );
  }

  aborted(): void {
    this.logger.info({ totalMs: this.elapsed() }, 'chat aborted');
  }

  failed(error: unknown): void {
    this.logger.error({ ...describeError(error), totalMs: this.elapsed() }, 'chat failed');
  }

  private elapsed(): number {
    return Math.round(performance.now() - this.startedAt);
  }
}
