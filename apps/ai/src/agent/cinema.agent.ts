import { SYSTEM_PROMPT } from '@/prompts/system.prompt';
import { RunTrace } from '@/telemetry';
import type { ChatTurn } from '@repo/contracts';
import { streamText, type LanguageModel } from 'ai';
import type { Logger } from 'pino';

export type RunInput = { turns: ChatTurn[]; signal: AbortSignal; logger: Logger };

export class CinemaAgent {
  constructor(private readonly model: LanguageModel) {}

  run({ turns, signal, logger }: RunInput) {
    const trace = new RunTrace(logger);
    return streamText({
      model: this.model,
      instructions: SYSTEM_PROMPT,
      messages: turns.map(({ role, text }) => ({ role, content: text })),
      abortSignal: signal,
      providerOptions: { openai: { reasoningEffort: 'none' } },
      onChunk: ({ chunk }) => {
        if (chunk.type === 'text-delta') trace.onText();
      },
      onEnd: ({ usage }) => trace.completed(usage),
      onAbort: () => trace.aborted(),
      onError: ({ error }) => trace.failed(error),
    });
  }
}
