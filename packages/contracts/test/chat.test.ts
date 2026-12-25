import { describe, expect, it } from 'vitest';
import { CHAT_MAX_QUESTION_LENGTH, chatBodySchema } from '../src';

const conversationId = '7f3a29a6-b4b0-4542-a0e1-d3d46bf2e93a';
const accepts = (change: object) =>
  chatBodySchema.safeParse({ conversationId, text: 'hi', ...change }).success;

describe('chatBodySchema', () => {
  it('trims the question and drops anything else the browser sends', () => {
    expect(
      chatBodySchema.parse({ conversationId, text: '  hi ', messages: [], userId: 'x' }),
    ).toEqual({
      conversationId,
      text: 'hi',
    });
  });

  it('writes the id the way Postgres does', () => {
    const upper = conversationId.toUpperCase();
    expect(chatBodySchema.parse({ conversationId: upper, text: 'hi' }).conversationId).toBe(
      conversationId,
    );
  });

  it('limits the question', () => {
    expect(accepts({ text: 'a'.repeat(CHAT_MAX_QUESTION_LENGTH) })).toBe(true);
    expect(accepts({ text: 'a'.repeat(CHAT_MAX_QUESTION_LENGTH + 1) })).toBe(false);
  });

  it.each([{ text: '   ' }, { text: 'a\0b' }, { conversationId: 'abc' }])(
    'rejects %j',
    (change) => {
      expect(accepts(change)).toBe(false);
    },
  );
});
