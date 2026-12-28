import type { CatalogClient } from '@/clients/catalog.client';
import { forceFinalAnswer, keepOneAnswer, LOOP_BUDGET } from '@/guardrails';
import { CardDeck, type ChatTurn } from '@/memory';
import { buildSystemPrompt } from '@/prompts/system.prompt';
import { RunTrace } from '@/telemetry';
import { createToolRegistry } from '@/tools';
import { isStepCount, streamText, type LanguageModel } from 'ai';
import type { Logger } from 'pino';

export type CinemaAgentDeps = {
  model: LanguageModel;
  catalog: CatalogClient;
  clock: () => Date;
};

export type RunInput = { turns: ChatTurn[]; signal: AbortSignal; logger: Logger };

export class CinemaAgent {
  constructor(private readonly deps: CinemaAgentDeps) {}

  get modelId(): string {
    const { model } = this.deps;
    return typeof model === 'string' ? model : model.modelId;
  }

  /** Runs the loop: the model may call tools several times before it answers. */
  run({ turns, signal, logger }: RunInput) {
    const { model, catalog, clock } = this.deps;
    const trace = new RunTrace(logger);
    const now = clock();
    const { stream } = streamText({
      model,
      instructions: buildSystemPrompt(now),
      messages: turns.map(({ role, text }) => ({ role, content: text })),
      tools: createToolRegistry({ catalog, deck: new CardDeck(), now }),
      stopWhen: isStepCount(LOOP_BUDGET.maxSteps),
      prepareStep: forceFinalAnswer,
      experimental_transform: keepOneAnswer,
      maxOutputTokens: LOOP_BUDGET.maxOutputTokens,
      maxRetries: LOOP_BUDGET.maxRetries,
      timeout: LOOP_BUDGET.timeout,
      abortSignal: signal,
      providerOptions: { openai: { reasoningEffort: 'none' } },
      onChunk: ({ chunk }) => {
        if (chunk.type === 'text-delta') trace.onText();
      },
      onEnd: (end) => trace.completed(end),
      onAbort: ({ reason }) => trace.aborted(reason),
      onError: ({ error }) => trace.failed(error),
    });
    return { stream, trace };
  }
}
