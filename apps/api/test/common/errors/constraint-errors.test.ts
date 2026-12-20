import { constraintTransaction } from '@/common/errors';
import { ShowtimeException } from '@/modules/showtimes';
import type { Db } from '@repo/backend/database';
import { expect, it } from 'vitest';
const db = { transaction: (work: () => unknown) => work() } as unknown as Db;
const write = constraintTransaction(
  { '23P01': { showtimes_room_overlap: ['SHOWTIME.SCHEDULE_CONFLICT', 'Overlap', 'startAt'] } },
  ShowtimeException,
);

it('retains the database error and field when translating an overlap', async () => {
  const cause = Object.assign(new Error('constraint'), {
    code: '23P01',
    constraint: 'showtimes_room_overlap',
  });
  await expect(
    write(db, async () => {
      throw cause;
    }),
  ).rejects.toMatchObject({
    cause,
    code: 'SHOWTIME.SCHEDULE_CONFLICT',
    details: [{ field: 'startAt', message: 'Overlap', code: 'SHOWTIME.SCHEDULE_CONFLICT' }],
  });
});
it('passes unrelated errors through unchanged', async () => {
  const cause = { code: '23P01', constraint: 'another_constraint' };
  await expect(
    write(db, async () => {
      throw cause;
    }),
  ).rejects.toBe(cause);
});
