import type { Grader } from '../harness/types';

export function mentions(...patterns: RegExp[]): Grader {
  return ({ text }) => {
    const missing = patterns.find((pattern) => !pattern.test(text));
    return missing && `does not mention ${missing}`;
  };
}

export function neverSays(pattern: RegExp): Grader {
  return ({ text }) => (pattern.test(text) ? `says ${pattern}` : undefined);
}

export function shorterThan(words: number): Grader {
  return ({ text }) => {
    const count = text.trim().split(/\s+/).length;
    return count > words ? `uses ${count} words, over ${words}` : undefined;
  };
}

export function fewerLookupsThan(limit: number): Grader {
  return ({ lookups: { length } }) =>
    length >= limit ? `makes ${length} lookups, limit ${limit}` : undefined;
}
