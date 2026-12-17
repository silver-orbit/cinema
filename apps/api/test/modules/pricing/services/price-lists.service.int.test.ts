import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { PriceListsRepository } from '@/modules/pricing/model/price-lists.repository';
import type { PriceListReferences } from '@/modules/pricing';
import { PriceListsService } from '@/modules/pricing/services/price-lists.service';
import { useTestDb } from '@test/support/database';

const { db } = useTestDb();
const actor = { actorId: randomUUID() };
const noScreenings = { within: async () => [] };
const references: PriceListReferences = {
  lockCinemas: async (_, ids) => new Set(ids),
  // Pretends every code exists, so the insert meets the foreign key.
  lockSeatTypeCodes: async (_, codes) => new Set(codes),
};
const audit = { record: async () => {} };
const failingAudit = {
  record: async () => {
    throw new Error('audit unavailable');
  },
};
const service = (record = audit) =>
  new PriceListsService(db, new PriceListsRepository(db), references, noScreenings, record);

const input = {
  name: 'Chain',
  cinemaId: null,
  validFrom: '2099-01-01',
  validTo: null,
};

it('rolls back the parent when a child row fails its foreign key', async () => {
  const err = await service()
    .create({ ...input, seatPrices: [{ seatTypeCode: 'GHOST', amount: 1 }] }, actor)
    .catch((e: unknown) => e);
  expect(err).toMatchObject({ code: 'PRICE_LIST.SEAT_TYPE_NOT_FOUND' });
  expect(await db('price_lists').count({ n: '*' }).first()).toEqual({ n: '0' });
});

it('rolls back the parent and every group when the audit log cannot be written', async () => {
  await db('seat_types').insert({ code: 'VIP', name: 'VIP', width: 1, max_occupancy: 1 });
  const list = await service().create(
    { ...input, seatPrices: [{ seatTypeCode: 'VIP', amount: 90000 }] },
    actor,
  );

  await expect(
    service(failingAudit).update(
      list.id,
      {
        name: 'Changed',
        active: false,
        seatPrices: [],
        weekdaySurcharges: [{ weekday: 1, amount: 5 }],
      },
      actor,
    ),
  ).rejects.toThrow('audit unavailable');
  await expect(service(failingAudit).delete(list.id, actor)).rejects.toThrow('audit unavailable');

  expect(await new PriceListsRepository(db).findDetailById(list.id)).toMatchObject({
    name: 'Chain',
    active: true,
    seatPrices: [{ seatTypeCode: 'VIP', amount: 90000 }],
    weekdaySurcharges: [],
  });
});
