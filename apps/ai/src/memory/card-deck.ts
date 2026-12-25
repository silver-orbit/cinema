import type { ChatShowtime, Referenced } from '@repo/contracts';

export const CARD_PREFIX = { movie: 'm', cinema: 'c', showtime: 's', price: 'p' } as const;
export type CardPrefix = (typeof CARD_PREFIX)[keyof typeof CARD_PREFIX];

/** Working memory of one run: gives each item a short name, so the model never copies long ids. */
export class CardDeck {
  private readonly refs = new Map<string, string>();
  private readonly showtimes = new Map<string, ChatShowtime>();

  add<T>(prefix: CardPrefix, items: T[], idOf: (item: T) => string): Referenced<T>[] {
    return items.map((item) => ({ ref: this.refOf(prefix, idOf(item)), ...item }));
  }

  addShowtimes(items: ChatShowtime[]): Referenced<ChatShowtime>[] {
    const cards = this.add(CARD_PREFIX.showtime, items, ({ id }) => id);
    cards.forEach((card) => this.showtimes.set(card.ref, card));
    return cards;
  }

  showtime(ref: string): ChatShowtime | undefined {
    return this.showtimes.get(ref);
  }

  private refOf(prefix: CardPrefix, id: string): string {
    const key = `${prefix}:${id}`;
    const known = this.refs.get(key);
    if (known) return known;
    const count = [...this.refs.keys()].filter((name) => name.startsWith(`${prefix}:`)).length;
    const ref = `${prefix}${count + 1}`;
    this.refs.set(key, ref);
    return ref;
  }
}
