import { describe, expect, it } from 'vitest';
import { firstAnswerOf } from '@/guardrails';

const ANSWER = 'Dạ, hủy ở Account ạ. [? Phim đang chiếu] [? Giá vé Coco [s1]]';

describe('firstAnswerOf', () => {
  it.each([
    ['the same answer again', '\nDạ, hủy ở Account ạ. [? Phim đang chiếu]'],
    ['stray words', ' tulip\n\nDạ, hủy ở Account ạ.'],
    ['a script', '\n\n<script>\nconst x = 1;\n</script> *\nDạ.'],
  ])('drops %s after the suggestions', (_case, rest) => {
    expect(firstAnswerOf(ANSWER + rest).trim()).toBe(ANSWER);
  });

  it.each([
    ['no suggestion', 'Có hai suất. [s1] [s2] Mời anh/chị xem.'],
    ['only suggestions at the end', ANSWER],
    ['cards after the suggestions', 'Có hai suất. [? Giá vé] [s1, s2] [l1].'],
  ])('keeps an answer with %s', (_case, answer) => {
    expect(firstAnswerOf(answer)).toBe(answer);
  });

  it('only ever grows while the answer streams in', () => {
    const whole = `${ANSWER} tulip\n\nDạ, hủy ở Account ạ. [? Rạp nào gần]`;
    let shown = '';
    for (let end = 1; end <= whole.length; end += 1) {
      const next = firstAnswerOf(whole.slice(0, end));
      expect(next.startsWith(shown)).toBe(true);
      shown = next;
    }
    expect(shown.trim()).toBe(ANSWER);
  });
});
