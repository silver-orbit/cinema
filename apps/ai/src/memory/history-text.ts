import type {
  ChatCinema,
  ChatMovie,
  ChatPrices,
  ChatRole,
  ChatShowtime,
  Referenced,
} from '@repo/contracts';
import { formatVietnamTime } from '@/tools/format-time';
import { CARD_PREFIX } from './card-deck';

export type ChatTurn = { role: ChatRole; text: string };

type Card = Referenced<unknown>;
type SavedMessage = { role: ChatRole; parts: Record<string, unknown>[] };

const REF = /\s*\[([a-z]\d+)\]/g;

/** What the model reads of an earlier message. Refs only live for one answer, so cards become words. */
export function toTurn({ role, parts }: SavedMessage): ChatTurn {
  const text = parts.flatMap((part) => (part.type === 'text' ? String(part.text) : [])).join(' ');
  if (role === 'user') return { role, text };

  const cards = new Map(parts.flatMap(readCards).map((card) => [card.ref, card]));
  const refs = new Set([...text.matchAll(REF)].map(([, ref]) => ref!));
  const shown = [...refs].flatMap((ref) => describeCard(cards.get(ref)) ?? []);
  const words = text.replace(REF, '').trim();
  return { role, text: shown.length ? `${words} (Cards shown: ${shown.join('; ')})` : words };
}

function readCards({ output }: Record<string, unknown>): Card[] {
  return (output as { items?: Card[] } | undefined)?.items ?? [];
}

function describeCard(card: Card | undefined): string | undefined {
  switch (card?.ref[0]) {
    case CARD_PREFIX.movie:
      return (card as Referenced<ChatMovie>).title;
    case CARD_PREFIX.cinema:
      return (card as Referenced<ChatCinema>).name;
    case CARD_PREFIX.showtime:
      return describeShowtime(card as Referenced<ChatShowtime>);
    case CARD_PREFIX.price:
      return `prices of ${describeShowtime((card as Referenced<ChatPrices>).showtime)}`;
  }
}

function describeShowtime({ movie, startAt, cinema }: ChatShowtime): string {
  return `${movie.title} ${formatVietnamTime(startAt)} at ${cinema.name}`;
}
