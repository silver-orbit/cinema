import { z } from 'zod';

export const chatMovieSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  synopsis: z.string().nullable(),
  posterUrl: z.string().nullable(),
  ageRating: z.string().nullable(),
  durationMinutes: z.number().nullable(),
  releaseDate: z.string(),
  genres: z.array(z.string()),
  status: z.string(),
});
export type ChatMovie = z.infer<typeof chatMovieSchema>;

export const chatCinemaSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  streetAddress: z.string(),
  ward: z.string(),
  province: z.string(),
  phone: z.string().nullable(),
});
export type ChatCinema = z.infer<typeof chatCinemaSchema>;

export const chatShowtimeSchema = z.object({
  id: z.string(),
  startAt: z.string(),
  endAt: z.string(),
  salesOpenAt: z.string().nullable(),
  orderCreationDeadline: z.string(),
  cinema: z.object({ id: z.string(), name: z.string() }),
  movie: z.object({
    id: z.string(),
    title: z.string(),
    slug: z.string(),
    posterUrl: z.string().nullable(),
    ageRating: z.string().nullable(),
  }),
  version: z.object({ dimension: z.string(), experience: z.string() }),
});
export type ChatShowtime = z.infer<typeof chatShowtimeSchema>;

export const chatSeatPricesSchema = z.object({
  showtimeId: z.string(),
  prices: z.array(z.object({ seatTypeCode: z.string(), amount: z.number() })),
});
export type ChatSeatPrices = z.infer<typeof chatSeatPricesSchema>;

export type ChatPrices = ChatSeatPrices & { showtime: ChatShowtime };

/** `ref` is a short name such as `s2`. The answer asks for its card by writing `[s2]`. */
export type Referenced<T> = T & { ref: string };

export type ChatToolResult<T> = {
  items: Referenced<T>[];
  /** Stands for all items at once, such as `l1`. Missing when nothing was found. */
  listRef?: string;
  /** Tells the model the total, or why the list is empty or cut. */
  note?: string;
};

/** The registry of `ai` and the chat panel are both checked against these names. */
export type ChatToolOutputs = {
  findMovies: ChatToolResult<ChatMovie>;
  findCinemas: ChatToolResult<ChatCinema>;
  findShowtimes: ChatToolResult<ChatShowtime>;
  getPrices: ChatToolResult<ChatPrices>;
};
export type ChatToolName = keyof ChatToolOutputs;

export type ChatCard =
  | { kind: 'movie'; item: Referenced<ChatMovie> }
  | { kind: 'cinema'; item: Referenced<ChatCinema> }
  | { kind: 'showtime'; item: Referenced<ChatShowtime> }
  | { kind: 'price'; item: Referenced<ChatPrices> };
