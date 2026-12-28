import type { TextStreamPart, ToolSet } from 'ai';

const SUGGESTION = String.raw`\[\?(?:[^[\]]|\[[^[\]]*\])*\]`;
const REFS = String.raw`\[[a-z\d,\s]*\]`;
/** From the first suggestion on, only more suggestions, card refs and the start of either belong. */
const ENDING = new RegExp(
  String.raw`${SUGGESTION}(?:${SUGGESTION}|${REFS}|[\s,;.])*(?:\[(?:\?(?:[^[\]]|\[[^[\]]*\]?)*|[a-z\d,\s]*))?`,
);

/** Models now and then answer a second time after the suggestions, often with stray words between. */
export function firstAnswerOf(text: string): string {
  const ending = ENDING.exec(text);
  return ending ? text.slice(0, ending.index + ending[0].length) : text;
}

/** Cuts it from the stream, so that nobody sees it and it is not saved. */
export function keepOneAnswer<Tools extends ToolSet>() {
  let received = '';
  let sent = 0;
  return new TransformStream<TextStreamPart<Tools>, TextStreamPart<Tools>>({
    transform(chunk, controller) {
      if (chunk.type === 'text-start') {
        received = '';
        sent = 0;
      }
      if (chunk.type !== 'text-delta') return controller.enqueue(chunk);
      received += chunk.text;
      const text = firstAnswerOf(received).slice(sent);
      sent += text.length;
      if (text) controller.enqueue({ ...chunk, text });
    },
  });
}
