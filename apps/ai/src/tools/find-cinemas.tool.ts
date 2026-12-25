import { CARD_PREFIX } from '@/memory';
import type { ChatCinema, ChatToolResult } from '@repo/contracts';
import { tool } from 'ai';
import { z } from 'zod';
import { matchName } from './match-name';
import { toModel } from './to-model';
import type { ToolContext } from './tool-context';

/** Showing every cinema lets the model map `HCM`, or a street, to a real one. */
const NO_MATCH =
  'No name matches that place. These are all CVA cinemas, so answer from their addresses.';

export function findCinemas({ catalog, deck }: ToolContext) {
  return tool({
    description: 'Find CVA cinemas and their addresses. Leave `place` out to list all.',
    inputSchema: z.object({
      place: z.string().optional().describe('City, ward or cinema name'),
    }),
    execute: async ({ place }): Promise<ChatToolResult<ChatCinema>> => {
      const cinemas = await catalog.cinemas();
      const found = place ? matchCinemas(cinemas, place) : cinemas;
      const missed = found.length === 0;
      return {
        items: deck.add(CARD_PREFIX.cinema, missed ? cinemas : found, ({ id }) => id),
        note: missed ? NO_MATCH : undefined,
      };
    },
    toModelOutput: toModel(
      ({ ref, name, streetAddress, ward, province, phone }: ChatCinema & { ref: string }) => ({
        ref,
        name,
        address: addressOf({ streetAddress, ward, province }),
        phone,
      }),
    ),
  });
}

export function matchCinemas(cinemas: ChatCinema[], place: string): ChatCinema[] {
  return matchName(cinemas, place, ({ name, ward, province }) => [name, ward, province]);
}

/** Lets the model map a nickname such as `HCM` to a real cinema and try again. */
export function describeCinemas(cinemas: ChatCinema[]): string {
  const names = cinemas.map((cinema) => `${cinema.name} (${addressOf(cinema)})`);
  return `No cinema matches that place. CVA cinemas: ${names.join(', ')}. If the customer means one of these, call again with its name.`;
}

function addressOf({
  streetAddress,
  ward,
  province,
}: Pick<ChatCinema, 'streetAddress' | 'ward' | 'province'>): string {
  return `${streetAddress}, ${ward}, ${province}`;
}
