import type { Env } from '@/config';
import { LOOP_BUDGET } from '@/guardrails';
import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';

/** Chat Completions is the API that OpenAI-compatible providers share. */
export function createModel(env: Env): LanguageModel {
  const openai = createOpenAI({
    apiKey: env.OPENAI_API_KEY,
    project: env.OPENAI_PROJECT_ID,
    baseURL: env.OPENAI_BASE_URL,
    fetch: fetchInTime,
  });
  return openai.chat(env.AI_MODEL);
}

/** The SDK starts `firstChunkMs` once the response opens, so a provider that never opens it is cut here. */
const fetchInTime: typeof fetch = async (input, init) => {
  const silence = new AbortController();
  const timer = setTimeout(
    () => silence.abort(new DOMException('The model did not respond', 'TimeoutError')),
    LOOP_BUDGET.timeout.firstChunkMs,
  );
  const signals = init?.signal ? [init.signal, silence.signal] : [silence.signal];
  try {
    return await fetch(input, { ...init, signal: AbortSignal.any(signals) });
  } finally {
    clearTimeout(timer);
  }
};
