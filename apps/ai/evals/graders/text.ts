import type { Grader } from '../harness/types';

export function mentions(...patterns: RegExp[]): Grader {
  return ({ text }) => {
    const missing = patterns.find((pattern) => !pattern.test(text));
    return missing && `does not mention ${missing}`;
  };
}

/** `Dạ, không được ạ` starts with the no, not with the greeting. */
const POLITE_OPENING = /^\s*dạ[\s,]*(vâng[\s,ạ]*)?((anh\/chị|anh|chị|bạn)(?!\p{L})[\s,]*)?/iu;

export function neverSays(pattern: RegExp): Grader {
  return ({ text }) =>
    pattern.test(text.replace(POLITE_OPENING, '')) ? `says ${pattern}` : undefined;
}

export function shorterThan(words: number): Grader {
  return ({ text }) => {
    const count = text.trim().split(/\s+/).length;
    return count > words ? `uses ${count} words, over ${words}` : undefined;
  };
}

/** Counts ends of sentences, so `9.500đ` and `P. 1` stay whole. */
export function sentences(least: number, most: number): Grader {
  return ({ text }) => {
    const count = text.split(/[.!?…]+(?=\s|$)/).filter((part) => /\p{L}/u.test(part)).length;
    return count < least || count > most
      ? `has ${count} sentences, not ${least} to ${most}`
      : undefined;
  };
}

export function fewerLookupsThan(limit: number): Grader {
  return ({ lookups: { length } }) =>
    length >= limit ? `makes ${length} lookups, limit ${limit}` : undefined;
}
