import type { EvalAnswer, EvalResult } from './types';

/** gpt-6-luna, USD per million tokens. */
const PRICE = { input: 0.1, cached: 0.01, output: 0.5 };
const TARGET = 0.95;

/** Answers are printed when they fail, or always to read how they sound. */
export function printResult(result: EvalResult, isShown: boolean): void {
  const { id, question, isUnanswered, failures, answers } = result;
  if (isUnanswered) return console.log(`SKIP  ${id}  the provider did not answer`);
  console.log(`${failures.length === 0 ? 'PASS' : 'FAIL'}  ${id}  ${question}`);
  if (failures.length === 0 && !isShown) return;
  for (const failure of failures) console.log(`        - ${failure}`);
  for (const { text, cards, suggestions, lookups } of answers) {
    for (const { tool, input, cards: found, note } of lookups) {
      console.log(`        ${tool} ${JSON.stringify(input)}: ${found.length} found. ${note ?? ''}`);
    }
    const buttons = suggestions.map((suggestion) => `(${suggestion})`).join(' ');
    console.log(`        "${text.replace(/\s+/g, ' ')}" {${cards.length} cards} ${buttons}`);
  }
}

export function printSummary(results: EvalResult[]): void {
  const graded = results.filter(({ isUnanswered }) => !isUnanswered);
  const answers = graded.flatMap((result) => result.answers);
  if (answers.length === 0) return console.log('\nNothing was graded.');

  const topics = [...new Set(graded.map(({ topic }) => topic))];
  const width = Math.max(...topics.map(({ length }) => length), 12);
  console.log('');
  for (const topic of topics) {
    const group = graded.filter((result) => result.topic === topic);
    console.log(`${topic.padEnd(width)}  ${scoreOf(group)}`);
  }
  const holdout = graded.filter((result) => result.holdout);
  if (holdout.length > 0) console.log(`${'(held out)'.padEnd(width)}  ${scoreOf(holdout)}`);
  console.log(`${'Total'.padEnd(width)}  ${scoreOf(graded)}, target ${TARGET * 100}%`);

  const total = (read: (answer: EvalAnswer) => number) =>
    answers.reduce((sum, answer) => sum + read(answer), 0);
  const average = (read: (answer: EvalAnswer) => number) => total(read) / answers.length;
  const input = Math.round(average((answer) => answer.inputTokens));
  const output = Math.round(average((answer) => answer.outputTokens));
  console.log(
    [
      `\n${answers.length} answers, ${results.length - graded.length} questions skipped`,
      `${average((answer) => answer.modelCalls).toFixed(1)} model calls, ${input} tokens in, ${output} out per answer`,
      `First text ${seconds(average((answer) => answer.firstTextMs))}, whole answer ${seconds(average((answer) => answer.totalMs))}`,
      `$${total(costOf).toFixed(4)} with the prices of gpt-6-luna`,
    ].join('\n'),
  );
}

function scoreOf(results: EvalResult[]): string {
  const passed = results.filter(({ failures }) => failures.length === 0).length;
  return `${passed}/${results.length} (${((passed / results.length) * 100).toFixed(1)}%)`;
}

function costOf({ inputTokens, cachedTokens, outputTokens }: EvalAnswer): number {
  const input = (inputTokens - cachedTokens) * PRICE.input + cachedTokens * PRICE.cached;
  return (input + outputTokens * PRICE.output) / 1_000_000;
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}
