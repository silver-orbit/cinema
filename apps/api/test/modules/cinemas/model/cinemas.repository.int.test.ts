import { CinemasRepository } from '@/modules/cinemas/model/cinemas.repository';
import { useTestDb } from '@test/support/database';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { expect, it } from 'vitest';

const { db } = useTestDb();

it('reads cinema details and holds a shared lock until the caller commits', async () => {
  const row = makeCinemaRow();
  await db('cinemas').insert(row);
  const cinemas = new CinemasRepository(db);
  const cinema = await cinemas.findById(row.id);
  expect(cinema).toMatchObject({ id: row.id, streetAddress: row.street_address });
  await db.transaction(async (trx) => {
    expect(await cinemas.with(trx).lockById(row.id, 'share')).toEqual(cinema);
    await expect(db('cinemas').where({ id: row.id }).forUpdate().noWait()).rejects.toMatchObject({
      code: '55P03',
    });
  });
});

it('locks only assignable cinemas in a batch, excluding closed cinemas', async () => {
  const open = makeCinemaRow();
  const closed = { ...makeCinemaRow(), status: 'closed' };
  await db('cinemas').insert([open, closed]);
  const cinemas = new CinemasRepository(db);
  expect(await cinemas.findById(open.id)).toMatchObject({ streetAddress: open.street_address });
  await db.transaction(async (trx) => {
    expect(await cinemas.lockAssignable(trx, [open.id, closed.id, open.id])).toEqual(
      new Set([open.id]),
    );
    await db('cinemas').where({ id: closed.id }).forUpdate().noWait();
    await expect(db('cinemas').where({ id: open.id }).forUpdate().noWait()).rejects.toMatchObject({
      code: '55P03',
    });
  });
});
