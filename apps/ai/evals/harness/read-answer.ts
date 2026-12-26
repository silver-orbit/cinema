import {
  splitAnswer,
  suggestionsIn,
  type ChatCard,
  type ChatToolName,
  type ChatToolOutputs,
  type ChatToolResult,
} from '@repo/contracts';
import type { UIDataTypes, UIMessage } from 'ai';
import type { EvalAnswer, Lookup } from './types';

type ChatTools = {
  [Name in ChatToolName]: { input: Record<string, unknown>; output: ChatToolOutputs[Name] };
};
export type AssistantMessage = UIMessage<unknown, UIDataTypes, ChatTools>;

const CARD_KINDS: Record<ChatToolName, ChatCard['kind']> = {
  findMovies: 'movie',
  findCinemas: 'cinema',
  findShowtimes: 'showtime',
  getPrices: 'price',
};

type ToolOutput = ChatToolResult<object>;
type VisibleAnswer = Pick<EvalAnswer, 'text' | 'suggestions' | 'cards' | 'unknownRefs' | 'lookups'>;

/** Reads a message as the chat panel does: named cards only, and no button for an asked question. */
export function readAnswer({ parts }: AssistantMessage, asked: string[]): VisibleAnswer {
  const lookups: Lookup[] = [];
  const deck = new Map<string, ChatCard[]>();
  for (const part of parts) {
    if (!('toolCallId' in part) || part.state !== 'output-available') continue;
    const tool = part.type.slice('tool-'.length) as ChatToolName;
    const { input, output } = part as { input: Lookup['input']; output: ToolOutput };
    const { items, listRef, note } = output;
    const cards = items.map((item) => ({ kind: CARD_KINDS[tool], item }) as ChatCard);
    lookups.push({ tool, input, cards, note });
    cards.forEach((card) => deck.set(card.item.ref, [card]));
    if (listRef) deck.set(listRef, cards);
  }

  const raw = parts.flatMap((part) => (part.type === 'text' ? part.text : [])).join(' ');
  const blocks = splitAnswer(raw);
  const text = blocks.flatMap((block) => (block.type === 'text' ? block.text : [])).join(' ');
  const refs = blocks.flatMap((block) => (block.type === 'cards' ? block.refs : []));
  const chosen = refs.flatMap((ref) => deck.get(ref) ?? []);
  const shown = [...chosen, ...cardsOfNamedMovies(lookups, chosen, text)];

  return {
    text,
    suggestions: suggestionsIn(raw).filter((text) => !asked.includes(text)),
    cards: [...new Map(shown.map((card) => [card.item.ref, card])).values()],
    unknownRefs: refs.filter((ref) => !deck.has(ref)),
    lookups,
  };
}

/** The panel adds the cards of a movie that is named without a ref, see `withNamedMovies` there. */
function cardsOfNamedMovies(lookups: Lookup[], chosen: ChatCard[], text: string): ChatCard[] {
  const found = lookups.flatMap(({ cards }) => cards);
  const shown = new Set(chosen.flatMap(movieTitleOf));
  const titles = new Set(found.flatMap(movieTitleOf));
  return [...titles]
    .filter((title) => text.includes(title) && !shown.has(title))
    .flatMap((title) => {
      const cards = found.filter((card) => movieTitleOf(card) === title);
      const kinds = (['price', 'showtime', 'movie'] as const).map((kind) =>
        cards.filter((card) => card.kind === kind),
      );
      return kinds.find(({ length }) => length > 0 && length <= 6) ?? [];
    });
}

export function movieTitleOf(card: ChatCard): string | [] {
  if (card.kind === 'movie') return card.item.title;
  if (card.kind === 'showtime') return card.item.movie.title;
  return card.kind === 'price' ? card.item.showtime.movie.title : [];
}
