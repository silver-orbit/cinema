import type { ChatShowtime, ChatToolResult, Referenced } from '@repo/contracts';

export const CARD_PREFIX = { movie: 'm', cinema: 'c', showtime: 's', price: 'p' } as const;
export type CardPrefix = (typeof CARD_PREFIX)[keyof typeof CARD_PREFIX];

const LIST_PREFIX = 'l';

/** Working memory of one run: gives each item a short name, so the model never copies long ids. */
export class CardDeck {
  private readonly refs = new Map<string, string>();
  private readonly showtimes = new Map<string, ChatShowtime>();
  private listCount = 0;

  /** Names each item, and the list as a whole, so an answer can show all of it with one ref. */
  add<T>(
    prefix: CardPrefix,
    items: T[],
    idOf: (item: T) => string,
  ): Pick<ChatToolResult<T>, 'items' | 'listRef'> {
    this.listCount += 1;
    return {
      items: items.map((item): Referenced<T> => ({ ref: this.refOf(prefix, idOf(item)), ...item })),
      listRef: `${LIST_PREFIX}${this.listCount}`,
    };
  }

  addShowtimes(showtimes: ChatShowtime[]) {
    const list = this.add(CARD_PREFIX.showtime, showtimes, ({ id }) => id);
    list.items.forEach((card) => this.showtimes.set(card.ref, card));
    return list;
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
