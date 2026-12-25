import { findCinemas } from './find-cinemas.tool';
import { findMovies } from './find-movies.tool';
import { findShowtimes } from './find-showtimes.tool';
import { getPrices } from './get-prices.tool';
import type { ToolContext } from './tool-context';

/** Everything the model may do: read the public catalog. */
export function createToolRegistry(context: ToolContext) {
  return {
    findMovies: findMovies(context),
    findCinemas: findCinemas(context),
    findShowtimes: findShowtimes(context),
    getPrices: getPrices(context),
  };
}

export type ToolRegistry = ReturnType<typeof createToolRegistry>;
