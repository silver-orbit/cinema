import type { LanguageModelUsage, StepResult, ToolSet } from 'ai';
import type { Logger } from 'pino';
import { describeError } from './describe-error';

type RunEnd = { usage: LanguageModelUsage; steps: StepResult<ToolSet>[] };

/** Writes one log line per question: how it went, never what was said. */
export class RunTrace {
  private readonly startedAt = performance.now();
  private firstTextMs: number | undefined;

  constructor(private readonly logger: Logger) {}

  onText(): void {
    this.firstTextMs ??= this.elapsed();
  }

  completed({ usage, steps }: RunEnd): void {
    this.logger.info(
      {
        steps: steps.length,
        tools: steps.flatMap(({ toolCalls }) => toolCalls.map(({ toolName }) => toolName)),
        toolErrors: steps.flatMap(({ content }) => content.flatMap(describeToolError)),
        inputTokens: usage.inputTokens,
        cachedTokens: usage.inputTokenDetails.cacheReadTokens,
        outputTokens: usage.outputTokens,
        firstTextMs: this.firstTextMs,
        totalMs: this.elapsed(),
      },
      'chat completed',
    );
  }

  /** Either the caller left or the run hit a time limit, which is worth a warning. */
  aborted(reason: unknown): void {
    const timedOut = reason instanceof Error && reason.name === 'TimeoutError';
    if (timedOut) this.logger.warn({ totalMs: this.elapsed() }, 'chat timed out');
    else this.logger.info({ totalMs: this.elapsed() }, 'chat aborted');
  }

  failed(error: unknown): void {
    this.logger.error({ ...describeError(error), totalMs: this.elapsed() }, 'chat failed');
  }

  private elapsed(): number {
    return Math.round(performance.now() - this.startedAt);
  }
}

function describeToolError(part: StepResult<ToolSet>['content'][number]) {
  return part.type === 'tool-error'
    ? [{ tool: part.toolName, reason: describeError(part.error).reason }]
    : [];
}
