import { CARD_PREFIX } from '@/memory';
import type { ChatPrices, ChatShowtime, ChatToolResult } from '@repo/contracts';
import { tool } from 'ai';
import { z } from 'zod';
import { formatVietnamTime } from './format-time';
import { toModel } from './to-model';
import type { ToolContext } from './tool-context';

const MAX_SHOWTIMES = 6;

const inputSchema = z.object({
  showtimes: z
    .array(z.string())
    .min(1)
    .max(MAX_SHOWTIMES)
    .describe('Refs of screenings found in this turn, such as ["s1", "s2"]'),
});

export function getPrices({ catalog, deck }: ToolContext) {
  const readPrices = async (showtime: ChatShowtime): Promise<ChatPrices> => ({
    ...(await catalog.prices(showtime.id)),
    showtime,
  });

  return tool({
    description:
      'Get ticket prices in VND by seat type. Pass every screening in one call. To compare days, pass some of each day.',
    inputSchema,
    execute: async ({ showtimes: refs }): Promise<ChatToolResult<ChatPrices>> => {
      const showtimes = [...new Set(refs)].flatMap((ref) => deck.showtime(ref) ?? []);
      if (showtimes.length === 0) {
        return { items: [], note: 'Unknown refs. Call findShowtimes first.' };
      }
      const results = await Promise.allSettled(showtimes.map(readPrices));
      const prices = results.flatMap((result) =>
        result.status === 'fulfilled' ? result.value : [],
      );
      const missing = results.find((result) => result.status === 'rejected');
      if (missing && prices.length === 0) throw missing.reason;
      return {
        ...deck.add(CARD_PREFIX.price, prices, ({ showtimeId }) => showtimeId),
        note: missing && 'The prices of the other screenings could not be read.',
      };
    },
    toModelOutput: toModel(({ ref, showtime, prices }: ChatPrices & { ref: string }) => ({
      ref,
      movie: showtime.movie.title,
      cinema: showtime.cinema.name,
      start: formatVietnamTime(showtime.startAt),
      prices,
    })),
  });
}
