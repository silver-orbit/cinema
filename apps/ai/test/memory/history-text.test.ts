import { describe, expect, it } from 'vitest';
import { toTurn } from '@/memory';
import { CINEMA, MOVIE, SHOWTIME } from '../support/catalog';

const lookup = (...items: object[]) => ({
  type: 'tool-x',
  state: 'output-available',
  output: { items },
});
const answer = (text: string, ...items: object[]) =>
  toTurn({ role: 'assistant', parts: [lookup(...items), { type: 'text', text }] }).text;

describe('toTurn', () => {
  it('keeps a question as it was typed', () => {
    expect(toTurn({ role: 'user', parts: [{ type: 'text', text: 'Ghế [a1]?' }] })).toEqual({
      role: 'user',
      text: 'Ghế [a1]?',
    });
  });

  it('describes the cards that were shown, in the order of the answer', () => {
    const second = { ref: 's2', ...SHOWTIME, movie: { ...MOVIE, title: 'Coco' } };
    expect(answer('Có hai suất. [s2] [s1]', { ref: 's1', ...SHOWTIME }, second)).toBe(
      'Có hai suất. (Cards shown: Coco 2026-12-25 19:20 at Cinova Sài Gòn; ' +
        'Inception 2026-12-25 19:20 at Cinova Sài Gòn)',
    );
  });

  it.each([
    ['m1', { ref: 'm1', ...MOVIE }, 'Inception'],
    ['c1', { ref: 'c1', ...CINEMA }, 'Cinova Sài Gòn'],
    [
      'p1',
      { ref: 'p1', showtime: SHOWTIME, prices: [] },
      'prices of Inception 2026-12-25 19:20 at',
    ],
  ])('describes card %s', (ref, item, words) => {
    expect(answer(`Đây. [${ref}]`, item)).toContain(`(Cards shown: ${words}`);
  });

  it('drops invented refs and cards that were not shown', () => {
    expect(answer('Không có. [s9]', { ref: 's1', ...SHOWTIME })).toBe('Không có.');
  });

  it('reads an answer that failed before any text as empty', () => {
    expect(toTurn({ role: 'assistant', parts: [{ type: 'step-start' }] }).text).toBe('');
  });
});
