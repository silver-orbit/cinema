import type { CinemaAgent } from '@/agent';
import { toTurn, type ChatTurn } from '@/memory';
import { readUIMessageStream, toUIMessageStream } from 'ai';
import { pino } from 'pino';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Scene } from '../fixtures/scenes';
import { endsNowhere, RULES } from '../graders/rules';
import { readAnswer, type AssistantMessage } from './read-answer';
import type { EvalAnswer, EvalCase, EvalContext, EvalResult, Grader } from './types';

const TIMEOUT_MS = 60_000;

export type RunOptions = {
  agent: CinemaAgent;
  scene: Scene;
  topic: string;
  /** Also asks every suggested question, since a button must lead somewhere. */
  followsSuggestions: boolean;
  /** Free providers refuse a question until their limit resets. */
  retries: number;
  retryDelayMs: number;
};

type Reply = { answer: EvalAnswer; turn: ChatTurn };

/** Asks every question in order. The rules grade each answer, the graders of the case the last. */
export async function runCase(testCase: EvalCase, options: RunOptions): Promise<EvalResult> {
  const { questions, graders = [] } = testCase;
  const turns: ChatTurn[] = [];
  const answers: EvalAnswer[] = [];
  const failures: string[] = [];
  const result = (isUnanswered: boolean): EvalResult => ({
    id: testCase.id,
    topic: options.topic,
    holdout: testCase.holdout ?? false,
    question: questions.join(' → '),
    isUnanswered,
    failures,
    answers,
  });

  for (const [index, question] of questions.entries()) {
    turns.push({ role: 'user', text: question });
    const reply = await askUntilAnswered(turns, options);
    if (!reply) return result(true);
    turns.push(reply.turn);
    answers.push(reply.answer);
    const isLast = index === questions.length - 1;
    const context = { scene: options.scene, questions: questions.slice(0, index + 1) };
    failures.push(
      ...grade(reply.answer, context, [...RULES, ...(isLast ? graders : [])]).map((failure) =>
        isLast ? failure : `answer ${index + 1} ${failure}`,
      ),
    );
  }

  if (options.followsSuggestions) {
    for (const suggestion of answers.at(-1)!.suggestions) {
      const reply = await askUntilAnswered([...turns, { role: 'user', text: suggestion }], options);
      if (!reply) return result(true);
      answers.push(reply.answer);
      const context = { scene: options.scene, questions: [...questions, suggestion] };
      failures.push(
        ...grade(reply.answer, context, [...RULES, endsNowhere]).map(
          (failure) => `suggests "${suggestion}", whose answer ${failure}`,
        ),
      );
    }
  }
  return result(false);
}

function grade(answer: EvalAnswer, context: EvalContext, graders: Grader[]): string[] {
  return graders.flatMap((grader) => grader(answer, context) ?? []);
}

async function askUntilAnswered(turns: ChatTurn[], options: RunOptions): Promise<Reply | null> {
  for (let attempt = 0; attempt <= options.retries; attempt += 1) {
    if (attempt > 0) await sleep(options.retryDelayMs);
    const reply = await ask(turns, options.agent);
    if (reply) return reply;
  }
  return null;
}

/** Null when the provider failed, which says nothing about the assistant. */
async function ask(turns: ChatTurn[], agent: CinemaAgent): Promise<Reply | null> {
  const startedAt = performance.now();
  let firstTextMs = 0;
  let cachedTokens = 0;
  // The log line of a run is the only place that has the cached part.
  const write = (line: string) => {
    cachedTokens = (JSON.parse(line) as { cachedTokens?: number }).cachedTokens ?? cachedTokens;
  };
  let message: AssistantMessage = { id: '', role: 'assistant', parts: [] };
  const { stream, trace } = agent.run({
    turns,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    logger: pino({}, { write }),
  });
  const chunks = toUIMessageStream({ stream });
  for await (const snapshot of readUIMessageStream<AssistantMessage>({ stream: chunks })) {
    message = snapshot;
    if (!firstTextMs && hasText(snapshot)) firstTextMs = performance.now() - startedAt;
  }

  const { status, inputTokens = 0, outputTokens = 0 } = trace.outcome;
  if (status !== 'completed') return null;
  const answer: EvalAnswer = {
    ...readAnswer(
      message,
      turns.map(({ text }) => text),
    ),
    modelCalls: message.parts.filter(({ type }) => type === 'step-start').length,
    inputTokens,
    cachedTokens,
    outputTokens,
    firstTextMs,
    totalMs: performance.now() - startedAt,
  };
  const parts = message.parts as Record<string, unknown>[];
  return { answer, turn: toTurn({ role: 'assistant', parts }) };
}

function hasText({ parts }: AssistantMessage): boolean {
  return parts.some((part) => part.type === 'text' && part.text.trim() !== '');
}
