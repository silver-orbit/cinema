import { MAX_ROWS, type ShowtimeFilters } from '@/clients/catalog.client';
import type { ChatShowtime } from '@repo/contracts';
import { showDateOf } from './show-date';
import type { ToolContext } from './tool-context';

export const PARTIAL_DAY =
  'Only part of a long day was searched. Ask for a cinema, a movie or a time.';

/** The catalog keeps a screening until sales close, a few minutes after its last new order. */
export async function findBookableShowtimes(
  { catalog, now }: Pick<ToolContext, 'catalog' | 'now'>,
  filters: ShowtimeFilters,
) {
  const found = await catalog.showtimes(filters);
  return {
    showtimes: found.filter(({ orderCreationDeadline }) => new Date(orderCreationDeadline) > now),
    isPartial: found.length >= MAX_ROWS,
  };
}

type Search = {
  filters?: Omit<ShowtimeFilters, 'showDate'>;
  matches: (show: ChatShowtime) => boolean;
};

/** Without a date the catalog lists every day in order, so one read finds the nearest match. */
export async function findNearestDay(
  context: Pick<ToolContext, 'catalog' | 'now'>,
  { filters, matches }: Search,
  after = '',
) {
  const { showtimes, isPartial } = await findBookableShowtimes(context, filters ?? {});
  const days = showtimes.filter(matches).map(({ startAt }) => showDateOf(startAt));
  return { day: days.find((day) => day > after) ?? days[0], isPartial };
}

/** An empty day says nothing about the others, so the note always covers them too. */
export async function describeEmptyDay(
  context: Pick<ToolContext, 'catalog' | 'now'>,
  search: Search,
  day: string,
): Promise<string> {
  const none = `No screening that can still be booked matches on ${day}.`;
  const nearest = await findNearestDay(context, search, day);
  if (nearest.day) return `${none} The nearest day with a match is ${nearest.day}: name it too.`;
  return nearest.isPartial
    ? `${none} Other days were not all searched, so do not say there are none.`
    : `${none} No other day has one either.`;
}
