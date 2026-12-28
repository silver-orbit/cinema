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

/** A button that repeats an earlier question only leads back to the same answer. */
export function notAskedYet(suggestions: string[], messages: ChatUiMessage[]): string[] {
  const asked = new Set(
    messages.flatMap((message) => (message.role === 'user' ? questionKey(textOf(message)) : [])),
  );
  return suggestions.filter((suggestion) => !asked.has(questionKey(suggestion)));
}

function questionKey(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\s?.!]+/g, ' ')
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

/** What a customer asks for goes first: a price, then a time, then the movie itself. */
const CARD_PREFERENCE: ChatCard['kind'][] = ['price', 'showtime', 'movie'];
const MAX_ADDED_CARDS = 6;

/** The model sometimes names a movie and forgets its card, so the missing ones are added at the end. */
export function withNamedMovies(message: ChatUiMessage, content: AnswerContent[]): AnswerContent[] {
  const shown = content.flatMap((block) => (block.type === 'cards' ? block.cards : []));
  const shownTitles = new Set(shown.flatMap(movieTitleOf));
  const text = content.flatMap((block) => (block.type === 'text' ? block.text : [])).join('\n');
  const found = [...new Set([...cardsOf(message).values()].flat())];
  const missing = namedTitles(found, text)
    .filter((title) => !shownTitles.has(title))
    .flatMap((title) => cardsFor(found.filter((card) => movieTitleOf(card) === title)));
  return missing.length > 0 ? [...content, { type: 'cards', cards: missing }] : content;
}

/** A long list would bury the answer, so the next kind of card is used instead. */
function cardsFor(cards: ChatCard[]): ChatCard[] {
  for (const kind of CARD_PREFERENCE) {
    const matching = cards.filter((card) => card.kind === kind);
    if (matching.length > 0 && matching.length <= MAX_ADDED_CARDS) return matching;
  }
  return [];
}

function movieTitleOf({ kind, item }: ChatCard): string | [] {
  if (kind === 'movie') return item.title;
  if (kind === 'showtime') return item.movie.title;
  return kind === 'price' ? item.showtime.movie.title : [];
}

/** Longer titles go first, so `Inside Out 2` is not also taken for `Inside Out`. */
function namedTitles(cards: ChatCard[], text: string): string[] {
  const titles = [...new Set(cards.flatMap(movieTitleOf))].sort((a, b) => b.length - a.length);
  let rest = text;
  const named = titles.flatMap((title) => {
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(title)}(?![\\p{L}\\p{N}])`, 'gu');
    const position = text.search(pattern);
    if (rest.search(pattern) < 0) return [];
    rest = rest.replace(pattern, ' ');
    return [{ title, position }];
  });
  return named.sort((a, b) => a.position - b.position).map(({ title }) => title);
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
