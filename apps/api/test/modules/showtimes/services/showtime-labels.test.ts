import { readShowtimeLabels, requiredLabel } from '@/modules/showtimes/services/showtime-labels';
import type { Knex } from 'knex';
import { expect, it, vi } from 'vitest';

it.each(['room', 'version', 'layout'])('reports a missing %s with its screening id', (kind) => {
  expect(() => requiredLabel(new Map<string, string>(), 'missing', kind, 'screening-42')).toThrow(
    `Missing ${kind} missing for screening screening-42`,
  );
});
it('fetches each unique room and version once on the supplied transaction', async () => {
  const trx = {} as Knex.Transaction;
  const venues = vi.fn(async () => new Map());
  const films = vi.fn(async () => new Map());
  await readShowtimeLabels(
    trx,
    [
      { roomId: 'a', movieVersionId: 'one' },
      { roomId: 'a', movieVersionId: 'two' },
      { roomId: 'b', movieVersionId: 'two' },
    ],
    { venues: { venues }, films: { films } },
  );
  expect(venues).toHaveBeenCalledExactlyOnceWith(trx, ['a', 'b']);
  expect(films).toHaveBeenCalledExactlyOnceWith(trx, ['one', 'two']);
});
