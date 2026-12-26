import type { ChatCard, ChatToolName } from '@repo/contracts';
import type { Scene, SceneName } from '../fixtures/scenes';

export type Lookup = {
  tool: ChatToolName;
  input: Record<string, unknown>;
  cards: ChatCard[];
  note?: string;
};

/** What the customer sees, how it was found and what it cost. */
export type EvalAnswer = {
  text: string;
  suggestions: string[];
  cards: ChatCard[];
  /** Refs the model made up; the app drops them. */
  unknownRefs: string[];
  lookups: Lookup[];
  modelCalls: number;
  inputTokens: number;
  /** Part of `inputTokens` that the provider had seen before and charges less for. */
  cachedTokens: number;
  outputTokens: number;
  firstTextMs: number;
  totalMs: number;
};

export type EvalContext = {
  scene: Scene;
  /** Everything the customer asked so far, this question last. */
  questions: string[];
};

/** Returns what is wrong, or undefined when the answer passes. */
export type Grader = (answer: EvalAnswer, context: EvalContext) => string | undefined;

export type EvalCase = {
  id: string;
  /** Earlier questions are asked first, in the same conversation. */
  questions: string[];
  /** The whole week at 15:00 when missing. */
  scene?: SceneName;
  /** What only this question needs. The rules in `graders/rules.ts` apply to every answer. */
  graders?: Grader[];
  /** Never used to improve the assistant, so its score shows whether a fix is general. */
  holdout?: boolean;
};

export type EvalTopic = { topic: string; cases: EvalCase[] };

export type EvalResult = {
  id: string;
  topic: string;
  holdout: boolean;
  question: string;
  /** The provider gave no answer after every retry, so nothing was graded. */
  isUnanswered: boolean;
  failures: string[];
  /** One for each question, then one for each followed suggestion. */
  answers: EvalAnswer[];
};
