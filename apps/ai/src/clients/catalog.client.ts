import { createServiceClient, type ServiceClient } from '@repo/backend';
import {
  chatCinemaSchema,
  chatMovieSchema,
  chatSeatPricesSchema,
  chatShowtimeSchema,
} from '@repo/contracts';
import { z } from 'zod';

/** The largest page the API gives. */
export const MAX_ROWS = 100;

export type MovieFilters = { genre?: string; status?: string };
export type ShowtimeFilters = {
  showDate?: string;
  movieId?: string;
  cinemaId?: string;
  timeFrom?: string;
  timeTo?: string;
  dimension?: string;
  experience?: string;
};

/** Reads the public catalog of the core API. */
export class CatalogClient {
  private readonly call: ServiceClient;

  constructor(baseUrl: string) {
    this.call = createServiceClient({ baseUrl });
  }

  movies(filters: MovieFilters = {}) {
    return this.list(chatMovieSchema, '/catalog/movies', filters);
  }

  cinemas() {
    return this.list(chatCinemaSchema, '/catalog/cinemas');
  }

  showtimes(filters: ShowtimeFilters) {
    return this.list(chatShowtimeSchema, '/catalog/showtimes', filters);
  }

  prices(showtimeId: string) {
    return this.call(chatSeatPricesSchema, { url: `/catalog/showtimes/${showtimeId}/prices` });
  }

  private list<Item extends z.ZodType>(item: Item, url: string, filters: object = {}) {
    return this.call(z.array(item), { url, params: { ...filters, limit: MAX_ROWS } });
  }
}
