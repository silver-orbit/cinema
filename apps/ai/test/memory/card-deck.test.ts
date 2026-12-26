import { describe, expect, it } from 'vitest';
import { CARD_PREFIX, CardDeck } from '@/memory';

const add = (deck: CardDeck, prefix: 'm' | 'c', ...ids: string[]) =>
  deck.add(
    prefix,
    ids.map((id) => ({ id })),
    ({ id }) => id,
  ).items;

describe('CardDeck', () => {
  it('numbers each kind on its own', () => {
    const deck = new CardDeck();
    expect(add(deck, CARD_PREFIX.movie, 'a', 'b').map(({ ref }) => ref)).toEqual(['m1', 'm2']);
    expect(add(deck, CARD_PREFIX.cinema, 'a').map(({ ref }) => ref)).toEqual(['c1']);
  });

  it('keeps the ref of an item that is found again', () => {
    const deck = new CardDeck();
    add(deck, CARD_PREFIX.movie, 'a', 'b');
    expect(add(deck, CARD_PREFIX.movie, 'c', 'a').map(({ ref }) => ref)).toEqual(['m3', 'm1']);
  });

  it('gives every list its own ref', () => {
    const deck = new CardDeck();
    const list = () => deck.add(CARD_PREFIX.movie, [{ id: 'a' }], ({ id }) => id).listRef;
    expect([list(), list()]).toEqual(['l1', 'l2']);
  });

  it('does not know refs of another run', () => {
    expect(new CardDeck().showtime('s1')).toBeUndefined();
  });
});
