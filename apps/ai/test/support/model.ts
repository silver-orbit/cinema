import type { LanguageModel } from 'ai';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';

type StreamResult = Awaited<ReturnType<MockLanguageModelV4['doStream']>>;
type Chunk = StreamResult['stream'] extends ReadableStream<infer T> ? T : never;

function finish(reason: 'stop' | 'tool-calls'): Chunk {
  return {
    type: 'finish',
    finishReason: { unified: reason, raw: undefined },
    usage: {
      inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
      outputTokens: { total: 5, text: 5, reasoning: undefined },
    },
  };
}

export function textStep(...words: string[]): Chunk[] {
  return [
    { type: 'text-start', id: '1' },
    ...words.map((delta): Chunk => ({ type: 'text-delta', id: '1', delta })),
    { type: 'text-end', id: '1' },
    finish('stop'),
  ];
}

export function toolStep(toolName: string, input: object): Chunk[] {
  return [
    { type: 'tool-call', toolCallId: 'call-1', toolName, input: JSON.stringify(input) },
    finish('tool-calls'),
  ];
}

/** Plays one step per model call, in order. */
export function scriptedModel(steps: Chunk[][], chunkDelayInMs = 0) {
  let call = 0;
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({ chunks: steps[call++] ?? textStep('?'), chunkDelayInMs }),
    }),
  });
}

export function brokenModel(error: Error): LanguageModel {
  return new MockLanguageModelV4({
    doStream: async () => {
      throw error;
    },
  });
}

/** Opens the answer, then never sends a word. */
export function silentModel() {
  return new MockLanguageModelV4({ doStream: async () => ({ stream: new ReadableStream() }) });
}
