import { describe, expect, it } from 'vitest';
import { splitAnswer, suggestionsIn } from '../src';

const ANSWER = 'Có hai suất. [s1] [s2] [? Giá vé Coco 9:00] [? Chiều mai thì sao?]';

describe('splitAnswer', () => {
  it('separates text and cards, and leaves suggestions out', () => {
    expect(splitAnswer(ANSWER)).toEqual([
      { type: 'text', text: 'Có hai suất.' },
      { type: 'cards', refs: ['s1', 's2'] },
    ]);
  });

  it('keeps the order when text follows the cards', () => {
    expect(splitAnswer('A [m1], [m2] B').map(({ type }) => type)).toEqual([
      'text',
      'cards',
      'text',
    ]);
  });

  it('shows a card once, however often the answer names it', () => {
    expect(splitAnswer('Có [m1] [m1]. Và [m1] [m2]')).toEqual([
      { type: 'text', text: 'Có' },
      { type: 'cards', refs: ['m1'] },
      { type: 'text', text: 'Và' },
      { type: 'cards', refs: ['m2'] },
    ]);
  });

  it.each([
    ['a list in one bracket', 'Có hai suất [s1, s2]'],
    ['punctuation after the refs', 'Có hai suất [s1], [s2].'],
  ])('reads %s', (_case, answer) => {
    expect(splitAnswer(answer)).toEqual([
      { type: 'text', text: 'Có hai suất' },
      { type: 'cards', refs: ['s1', 's2'] },
    ]);
  });

  it('never shows half a mark, wherever the stream is cut', () => {
    for (let end = 1; end <= ANSWER.length; end++) {
      const shown = splitAnswer(ANSWER.slice(0, end)).flatMap((block) =>
        block.type === 'text' ? block.text : [],
      );
      expect(shown.join('')).not.toMatch(/[[\]]|Giá|Chiều/);
    }
  });
});

describe('suggestionsIn', () => {
  it('reads the suggestions in order', () => {
    expect(suggestionsIn(ANSWER)).toEqual(['Giá vé Coco 9:00', 'Chiều mai thì sao?']);
  });

  it('allows an answer without any', () => {
    expect(suggestionsIn('Chào bạn. [m1]')).toEqual([]);
  });

  it('drops a ref inside a suggestion', () => {
    const answer = 'Có Coco. [? Giá vé Coco [s1]]';
    expect(suggestionsIn(answer)).toEqual(['Giá vé Coco']);
    expect(splitAnswer(answer)).toEqual([{ type: 'text', text: 'Có Coco.' }]);
  });

  it('ignores one that is not finished', () => {
    expect(suggestionsIn('Chào. [? Phim hôm nay] [? Rạp nà')).toEqual(['Phim hôm nay']);
  });

  it('keeps three at most and drops repeats, empty and long ones', () => {
    const long = 'x'.repeat(61);
    expect(suggestionsIn(`[? a] [?] [? a] [? ${long}] [?b] [? c] [? d]`)).toEqual(['a', 'b', 'c']);
  });
});
