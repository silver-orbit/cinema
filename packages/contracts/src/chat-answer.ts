export type AnswerBlock = { type: 'text'; text: string } | { type: 'cards'; refs: string[] };

const MAX_SUGGESTIONS = 3;
const MAX_SUGGESTION_LENGTH = 60;

/** `[s1]`, and also `[s1, s2]`, which the model writes now and then. */
const REFS = /\s*\[[a-z]\d+(?:\s*,\s*[a-z]\d+)*\]/;
const REF_GROUP = new RegExp(`((?:${REFS.source}[,;.]?)+)`);
const REF = /[a-z]\d+/g;
const SUGGESTION = /\s*\[\?((?:[^[\]]|\[[^[\]]*\])*)\]/g;
/** The end of a streamed answer may be half a ref or half a suggestion. */
const UNFINISHED = /\s*\[(?:(?:[a-z]\d+\s*,\s*)*[a-z]?\d*|\?(?:[^[\]]|\[[^[\]]*\]?)*)$/;

/** Splits `Two shows [s1] [s2] tonight [? Prices]` into text and card blocks, each ref once. */
export function splitAnswer(answer: string): AnswerBlock[] {
  const seen = new Set<string>();
  return answer
    .replace(SUGGESTION, '')
    .replace(UNFINISHED, '')
    .split(REF_GROUP)
    .flatMap((part, index): AnswerBlock[] => {
      const isRefGroup = index % 2 === 1;
      if (!isRefGroup) return part.trim() ? [{ type: 'text', text: part.trim() }] : [];
      const refs = [...new Set(part.match(REF))].filter((ref) => !seen.has(ref));
      refs.forEach((ref) => seen.add(ref));
      return refs.length > 0 ? [{ type: 'cards', refs }] : [];
    });
}

/** What the customer may ask next, written by the model as `[? Prices of Coco]`. */
export function suggestionsIn(answer: string): string[] {
  const found = [...answer.matchAll(SUGGESTION)]
    .map(([, text]) => text!.replace(new RegExp(REFS, 'g'), '').trim())
    .filter((text) => text !== '' && text.length <= MAX_SUGGESTION_LENGTH);
  return [...new Set(found)].slice(0, MAX_SUGGESTIONS);
}
