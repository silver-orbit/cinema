import {
  splitAnswer,
  type ChatCinema,
  type ChatMovie,
  type ChatPrices,
  type ChatRole,
  type ChatShowtime,
  type Referenced,
} from '@repo/contracts';
import { formatVietnamTime } from '@/tools/format-time';
import { CARD_PREFIX } from './card-deck';

export type ChatTurn = { role: ChatRole; text: string };

type Card = Referenced<unknown>;
type Lookup = { items?: Card[]; listRef?: string };

/** Enough to understand "the second one"; the model looks things up again anyway. */
const MAX_DESCRIBED = 10;
type SavedMessage = { role: ChatRole; parts: Record<string, unknown>[] };

/** What the model reads of an earlier message. Refs only live for one answer, so cards become words. */
export function toTurn({ role, parts }: SavedMessage): ChatTurn {
  const text = parts.flatMap((part) => (part.type === 'text' ? String(part.text) : [])).join(' ');
  if (role === 'user') return { role, text };

  const cards = cardsOf(parts.map(({ output }) => (output ?? {}) as Lookup));
  const blocks = splitAnswer(text);
  const words = blocks.flatMap((block) => (block.type === 'text' ? block.text : [])).join(' ');
  const refs = blocks.flatMap((block) => (block.type === 'cards' ? block.refs : []));
  const shown = [...new Set(refs.flatMap((ref) => cards.get(ref) ?? []).flatMap(describeCard))];
  if (shown.length === 0) return { role, text: words };
  const label =
    shown.length > MAX_DESCRIBED
      ? `Cards shown then: all ${shown.length}, starting with`
      : 'Cards shown then:';
  return { role, text: `${words} (${label} ${shown.slice(0, MAX_DESCRIBED).join('; ')})` };
}

/** One card for the ref of an item, all cards for the ref of a list. */
function cardsOf(lookups: Lookup[]): Map<string, Card[]> {
  return new Map(
    lookups.flatMap(({ items = [], listRef }) => [
      ...items.map((item): [string, Card[]] => [item.ref, [item]]),
      ...(listRef ? [[listRef, items] as [string, Card[]]] : []),
    ]),
  );
}

function describeCard(card: Card): string | [] {
  switch (card.ref[0]) {
    case CARD_PREFIX.movie:
      return (card as Referenced<ChatMovie>).title;
    case CARD_PREFIX.cinema:
      return (card as Referenced<ChatCinema>).name;
    case CARD_PREFIX.showtime:
      return describeShowtime(card as Referenced<ChatShowtime>);
    case CARD_PREFIX.price:
      return `prices of ${describeShowtime((card as Referenced<ChatPrices>).showtime)}`;
    default:
      return [];
  }
}

function describeShowtime({ movie, startAt, cinema }: ChatShowtime): string {
  return `${movie.title} ${formatVietnamTime(startAt)} at ${cinema.name}`;
}
