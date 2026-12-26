import type { AnswerBlock, ChatCard } from '@repo/contracts';
import type { ChatUiMessage, ChatUiPart, ChatToolPart } from './chat.types';

const TOOL_PART_TYPES: Record<ChatToolPart['type'], true> = {
  'tool-findMovies': true,
  'tool-findCinemas': true,
  'tool-findShowtimes': true,
  'tool-getPrices': true,
};

export function textOf(message: ChatUiMessage): string {
  return message.parts
    .flatMap((part) => (part.type === 'text' ? part.text : []))
    .join(' ')
    .trim();
}

export function toolPartsOf(message: ChatUiMessage): ChatToolPart[] {
  return message.parts.filter(isToolPart);
}

/** The model may call a tool that does not exist, which also arrives as a `tool-` part. */
function isToolPart(part: ChatUiPart): part is ChatToolPart {
  return Object.hasOwn(TOOL_PART_TYPES, part.type);
}

export type AnswerContent = { type: 'text'; text: string } | { type: 'cards'; cards: ChatCard[] };

/** Puts the found cards where the answer names them, each once. Refs the model made up are dropped. */
export function contentOf(message: ChatUiMessage, blocks: AnswerBlock[]): AnswerContent[] {
  const deck = cardsOf(message);
  const pick = (refs: string[]) => refs.flatMap((ref) => deck.get(ref) ?? []);
  const named = blocks.flatMap((block) => (block.type === 'cards' ? pick(block.refs) : []));
  // A price card already names its screening, so that screening needs no card of its own.
  const priced = new Set(
    named.flatMap(({ kind, item }) => (kind === 'price' ? item.showtimeId : [])),
  );
  const shown = new Set<ChatCard>();
  const isRepeated = (card: ChatCard) =>
    shown.has(card) || (card.kind === 'showtime' && priced.has(card.item.id));

  return blocks.flatMap((block): AnswerContent[] => {
    if (block.type === 'text') return [block];
    const cards = pick(block.refs).filter((card) => {
      if (isRepeated(card)) return false;
      shown.add(card);
      return true;
    });
    return cards.length > 0 ? [{ type: 'cards', cards }] : [];
  });
}

type MovieCard = Extract<ChatCard, { kind: 'movie' }>;

/** The model sometimes names a movie and forgets its card, so the missing ones are added at the end. */
export function withNamedMovies(message: ChatUiMessage, content: AnswerContent[]): AnswerContent[] {
  const shown = content.flatMap((block) => (block.type === 'cards' ? block.cards : []));
  const shownIds = new Set(shown.flatMap(movieIdOf));
  const text = content.flatMap((block) => (block.type === 'text' ? block.text : [])).join('\n');
  const missing = namedMovies(message, text).filter(({ item }) => !shownIds.has(item.id));
  return missing.length > 0 ? [...content, { type: 'cards', cards: missing }] : content;
}

function movieIdOf({ kind, item }: ChatCard): string | [] {
  if (kind === 'movie') return item.id;
  if (kind === 'showtime') return item.movie.id;
  return kind === 'price' ? item.showtime.movie.id : [];
}

/** Longer titles go first, so `Inside Out 2` is not also taken for `Inside Out`. */
function namedMovies(message: ChatUiMessage, text: string): MovieCard[] {
  const found = [...cardsOf(message).values()].flat().filter((card) => card.kind === 'movie');
  const movies = [...new Set(found)].sort((a, b) => b.item.title.length - a.item.title.length);
  let rest = text;
  const named = movies.flatMap((card) => {
    const title = new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(card.item.title)}(?![\\p{L}\\p{N}])`,
      'gu',
    );
    const position = text.search(title);
    if (rest.search(title) < 0) return [];
    rest = rest.replace(title, ' ');
    return [{ card, position }];
  });
  return named.sort((a, b) => a.position - b.position).map(({ card }) => card);
}

function escapeRegExp(title: string): string {
  return title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Everything the tools found, by the short names the answer uses: one item, or a whole list. */
function cardsOf(message: ChatUiMessage): Map<string, ChatCard[]> {
  const byRef = new Map<string, ChatCard[]>();
  for (const part of toolPartsOf(message)) {
    for (const card of readCards(part)) byRef.set(card.item.ref, [card]);
  }
  for (const part of toolPartsOf(message)) {
    const listRef = part.state === 'output-available' ? part.output.listRef : undefined;
    // Items found twice must stay the same object, so each card is shown once.
    if (listRef)
      byRef.set(
        listRef,
        readCards(part).flatMap(({ item }) => byRef.get(item.ref)!),
      );
  }
  return byRef;
}

function readCards(part: ChatToolPart): ChatCard[] {
  if (part.state !== 'output-available') return [];
  switch (part.type) {
    case 'tool-findMovies':
      return part.output.items.map((item) => ({ kind: 'movie', item }));
    case 'tool-findCinemas':
      return part.output.items.map((item) => ({ kind: 'cinema', item }));
    case 'tool-findShowtimes':
      return part.output.items.map((item) => ({ kind: 'showtime', item }));
    case 'tool-getPrices':
      return part.output.items.map((item) => ({ kind: 'price', item }));
  }
}
