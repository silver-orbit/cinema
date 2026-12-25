import type { Env } from '@/config';
import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';

/** Chat Completions is the API that OpenAI-compatible providers share. */
export function createModel(env: Env): LanguageModel {
  const openai = createOpenAI({
    apiKey: env.OPENAI_API_KEY,
    project: env.OPENAI_PROJECT_ID,
    baseURL: env.OPENAI_BASE_URL,
  });
  return openai.chat(env.AI_MODEL);
}
