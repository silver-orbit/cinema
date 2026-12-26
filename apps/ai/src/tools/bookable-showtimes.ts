import { MAX_ROWS, type ShowtimeFilters } from '@/clients/catalog.client';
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
