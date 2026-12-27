import { useTestDb } from '@test/support/database';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { makeCinemaRow } from '@test/support/factories/cinemas';
import { makeUserRow } from '@test/support/factories/users';
import { adminBearer, bearer, createTestApp } from '@test/support/helpers';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

const { db } = useTestDb();
const app = createTestApp({ db });
const admin = makeUserRow();
let token: string;

type ErrorBody = { code: string; errors?: { field: string; code: string }[] };
type Detail = {
  id: string;
  cinemaId: string | null;
  validFrom: string;
  validTo: string | null;
  active: boolean;
  seatPrices: { seatTypeCode: string; amount: number }[];
  dimensionSurcharges: { dimension: string; amount: number }[];
  experienceSurcharges: { experience: string; amount: number }[];
  weekdaySurcharges: { weekday: number; amount: number }[];
};

beforeEach(async () => {
  await db('users').insert({ ...admin, role: 'admin' });
  token = await adminBearer(db, admin.id);
  await db('seat_types').insert([
    { code: 'STANDARD', name: 'Standard', width: 1, max_occupancy: 1 },
    { code: 'VIP', name: 'VIP', width: 1, max_occupancy: 1 },
  ]);
});

const chain = (fields: Record<string, unknown> = {}) => ({
  name: 'Chain',
  cinemaId: null,
  validFrom: '2099-01-01',
  validTo: '2099-01-31',
  seatPrices: [{ seatTypeCode: 'STANDARD', amount: 75000 }],
  ...fields,
});

const create = (body: object) =>
  request(app).post('/api/v1/admin/price-lists').set('authorization', token).send(body);
const patch = (id: string, body: object) =>
  request(app).patch(`/api/v1/admin/price-lists/${id}`).set('authorization', token).send(body);
const remove = (id: string) =>
  request(app).delete(`/api/v1/admin/price-lists/${id}`).set('authorization', token);
const created = async (body: object) =>
  ((await create(body).expect(201)).body as { data: Detail }).data;
const code = (res: request.Response) => (res.body as ErrorBody).code;

async function auditActions(targetId: string) {
  const rows = await db<{ target_id: string; action: string; created_at: Date }>('audit_logs')
    .where({ target_id: targetId })
    .orderBy('created_at');
  return rows.map((row) => row.action);
}

describe('access', () => {
  it('needs a signed-in admin', async () => {
    await request(app).get('/api/v1/admin/price-lists').expect(401);
    for (const role of ['staff', 'manager'] as const) {
      const res = await request(app)
        .post('/api/v1/admin/price-lists')
        .set('authorization', await bearer(role))
        .send(chain());
      expect(res.status).toBe(403);
    }
  });
});

describe('POST /admin/price-lists', () => {
  it('creates a cinema list with four groups, drops parent IDs from rows and audits it', async () => {
    const cinema = makeCinemaRow();
    await db('cinemas').insert(cinema);
    const other = randomUUID();

    const list = await created({
      name: '  December  ',
      cinemaId: cinema.id,
      validFrom: '2099-12-01',
      validTo: '2099-12-31',
      seatPrices: [{ seatTypeCode: 'vip', amount: 100000, priceListId: other }],
      dimensionSurcharges: [{ dimension: '3D', amount: 20000 }],
      experienceSurcharges: [{ experience: 'IMAX', amount: 40000 }],
      weekdaySurcharges: [{ weekday: 7, amount: 0 }],
    });
    expect(list).toMatchObject({
      cinemaId: cinema.id,
      name: 'December',
      active: true,
      seatPrices: [{ seatTypeCode: 'VIP', amount: 100000 }],
      dimensionSurcharges: [{ dimension: '3D', amount: 20000 }],
      experienceSurcharges: [{ experience: 'IMAX', amount: 40000 }],
      weekdaySurcharges: [{ weekday: 7, amount: 0 }],
    });
    expect(list.seatPrices[0]).not.toHaveProperty('priceListId');
    expect(await db('seat_prices').where({ price_list_id: other })).toEqual([]);
    expect(await auditActions(list.id)).toEqual(['price_list.create']);

    const read = await request(app)
      .get(`/api/v1/admin/price-lists/${list.id}`)
      .set('authorization', token)
      .expect(200);
    expect(read.body.data).toEqual(list);
  });

  it('defaults validTo to never ending and groups to empty', async () => {
    const list = await created({ name: 'Open', cinemaId: null, validFrom: '2099-01-01' });
    expect(list).toMatchObject({ validTo: null, seatPrices: [], weekdaySurcharges: [] });
  });

  it.each([
    ['a negative amount', { seatPrices: [{ seatTypeCode: 'VIP', amount: -1 }] }],
    ['a fractional amount', { seatPrices: [{ seatTypeCode: 'VIP', amount: 1.5 }] }],
    [
      'a repeated seat type',
      {
        seatPrices: [
          { seatTypeCode: 'VIP', amount: 1 },
          { seatTypeCode: 'vip', amount: 2 },
        ],
      },
    ],
    [
      'a repeated weekday',
      {
        weekdaySurcharges: [
          { weekday: 1, amount: 1 },
          { weekday: 1, amount: 2 },
        ],
      },
    ],
    ['weekday 0', { weekdaySurcharges: [{ weekday: 0, amount: 1 }] }],
    ['an unknown dimension', { dimensionSurcharges: [{ dimension: '4D', amount: 1 }] }],
    ['a blank name', { name: '   ' }],
    ['an end before the start', { validFrom: '2099-01-02', validTo: '2099-01-01' }],
    ['year 0000', { validFrom: '0000-01-01' }],
  ])('rejects %s with 400', async (_, fields) => {
    expect(code(await create(chain(fields)).expect(400))).toBe('VALIDATION');
  });

  it('returns 404 for an unknown or closed cinema and lists every unknown seat type', async () => {
    const closed = makeCinemaRow();
    await db('cinemas').insert({ ...closed, status: 'closed' });
    for (const cinemaId of [randomUUID(), closed.id])
      expect(code(await create(chain({ cinemaId })).expect(404))).toBe(
        'PRICE_LIST.CINEMA_NOT_FOUND',
      );

    const res = await create(
      chain({
        seatPrices: [
          { seatTypeCode: 'GHOST', amount: 1 },
          { seatTypeCode: 'VIP', amount: 1 },
          { seatTypeCode: 'SOFA', amount: 1 },
        ],
      }),
    ).expect(404);
    expect(code(res)).toBe('PRICE_LIST.SEAT_TYPE_NOT_FOUND');
    expect((res.body as ErrorBody).errors?.map((e) => e.field)).toEqual([
      'seatPrices.0',
      'seatPrices.2',
    ]);
    expect(await db('price_lists').count({ n: '*' }).first()).toEqual({ n: '0' });
  });
});

describe('overlapping dates', () => {
  it('lets only one of two concurrent overlapping chain lists in', async () => {
    const results = await Promise.all([create(chain()), create(chain({ name: 'Other' }))]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(code(results.find((r) => r.status === 409)!)).toBe('PRICE_LIST.OVERLAP');
  });

  it('counts both ends, treats a null end as forever and lets the next day start', async () => {
    await created(chain());
    expect(code(await create(chain({ validFrom: '2099-01-31', validTo: null })).expect(409))).toBe(
      'PRICE_LIST.OVERLAP',
    );
    const open = await created(chain({ validFrom: '2099-02-01', validTo: null }));
    expect(
      code(await create(chain({ validFrom: '2200-01-01', validTo: '2200-01-01' })).expect(409)),
    ).toBe('PRICE_LIST.OVERLAP');
    expect(open.validTo).toBeNull();
  });

  it('allows the same dates for the chain, another cinema and an inactive list', async () => {
    const [a, b] = [makeCinemaRow(), makeCinemaRow()];
    await db('cinemas').insert([a, b]);
    await created(chain());
    await created(chain({ cinemaId: a.id }));
    await created(chain({ cinemaId: b.id }));
    expect(code(await create(chain({ cinemaId: a.id })).expect(409))).toBe('PRICE_LIST.OVERLAP');

    const inactive = await created(chain({ active: false }));
    expect(code(await patch(inactive.id, { active: true }).expect(409))).toBe('PRICE_LIST.OVERLAP');
  });

  it('frees the dates when a list is switched off and blocks switching it back on', async () => {
    const first = await created(chain());
    await patch(first.id, { active: false }).expect(200);
    const second = await created(chain({ name: 'Second' }));
    expect(code(await patch(first.id, { active: true }).expect(409))).toBe('PRICE_LIST.OVERLAP');
    await patch(second.id, { active: false }).expect(200);
    await patch(first.id, { active: true }).expect(200);
  });
});

describe('PATCH /admin/price-lists/:id', () => {
  it('keeps omitted groups, replaces sent ones and clears [] ones', async () => {
    const list = await created(
      chain({
        dimensionSurcharges: [{ dimension: '3D', amount: 20000 }],
        weekdaySurcharges: [{ weekday: 6, amount: 10000 }],
      }),
    );

    const res = await patch(list.id, {
      seatPrices: [
        { seatTypeCode: 'STANDARD', amount: 0 },
        { seatTypeCode: 'VIP', amount: 90000 },
      ],
      weekdaySurcharges: [],
    }).expect(200);
    const after = (res.body as { data: Detail }).data;
    expect(after.seatPrices).toEqual([
      { seatTypeCode: 'STANDARD', amount: 0 },
      { seatTypeCode: 'VIP', amount: 90000 },
    ]);
    expect(after.dimensionSurcharges).toEqual([{ dimension: '3D', amount: 20000 }]);
    expect(after.weekdaySurcharges).toEqual([]);
    expect(await auditActions(list.id)).toEqual(['price_list.create', 'price_list.update']);
  });

  it('checks the dates as they will be after the patch', async () => {
    const list = await created(chain());
    const res = await patch(list.id, { validFrom: '2099-02-01' }).expect(422);
    expect(code(res)).toBe('PRICE_LIST.INVALID_DATES');
    await patch(list.id, { validFrom: '2099-02-01', validTo: null }).expect(200);
  });

  it('returns 404 for an unknown list, cinema or seat type and 400 for an empty body', async () => {
    const list = await created(chain());
    expect(code(await patch(randomUUID(), { name: 'X' }).expect(404))).toBe('PRICE_LIST.NOT_FOUND');
    expect(code(await patch(list.id, { cinemaId: randomUUID() }).expect(404))).toBe(
      'PRICE_LIST.CINEMA_NOT_FOUND',
    );
    expect(
      code(
        await patch(list.id, { seatPrices: [{ seatTypeCode: 'GHOST', amount: 1 }] }).expect(404),
      ),
    ).toBe('PRICE_LIST.SEAT_TYPE_NOT_FOUND');
    await patch(list.id, {}).expect(400);
  });

  it('writes no audit row when nothing changes', async () => {
    const list = await created(chain());
    await patch(list.id, { name: 'Chain', seatPrices: list.seatPrices }).expect(200);
    expect(await auditActions(list.id)).toEqual(['price_list.create']);
  });
});

describe('screenings on sale', () => {
  let cinemaId: string;
  let screeningId: string;

  beforeEach(async () => {
    const catalog = await createCatalogFixture(db);
    cinemaId = catalog.cinemaId;
    await db('seats').insert({
      layout_id: catalog.layoutId,
      seat_type_code: 'COUPLE',
      x: 0,
      y: 0,
      row_label: 'A',
      column_number: 1,
      status: 'active',
    });
    screeningId = randomUUID();
    await db('showtimes').insert({
      ...catalog.screening,
      id: screeningId,
      start_at: '2099-01-10T19:00:00+07:00',
      end_at: '2099-01-10T20:30:00+07:00',
      blocked_until: '2099-01-10T20:45:00+07:00',
      sales_open_at: '2026-01-01T00:00:00+07:00',
      sales_close_at: '2099-01-10T19:00:00+07:00',
      status: 'published',
      published_at: new Date(),
    });
  });

  const couple = { seatPrices: [{ seatTypeCode: 'COUPLE', amount: 150000 }] };

  it('refuses to leave a screening on sale without a base price', async () => {
    const list = await created(chain(couple));
    const elsewhere = makeCinemaRow();
    await db('cinemas').insert(elsewhere);

    for (const body of [
      { seatPrices: [] },
      { active: false },
      { validFrom: '2099-01-11' },
      { validTo: '2099-01-09' },
      { cinemaId: elsewhere.id },
    ]) {
      const res = await patch(list.id, body).expect(409);
      expect(code(res)).toBe('PRICE_LIST.IN_USE');
    }
    expect(code(await remove(list.id).expect(409))).toBe('PRICE_LIST.IN_USE');

    const kept = await request(app)
      .get(`/api/v1/admin/price-lists/${list.id}`)
      .set('authorization', token)
      .expect(200);
    expect(kept.body.data).toMatchObject({ ...couple, active: true, validFrom: '2099-01-01' });
    expect(await auditActions(list.id)).toEqual(['price_list.create']);
  });

  it('allows the change when another list still prices the screening', async () => {
    const list = await created(chain(couple));
    await created(chain({ name: 'Local', cinemaId, ...couple }));
    await patch(list.id, { seatPrices: [] }).expect(200);
    await remove(list.id).expect(204);
    expect(await auditActions(list.id)).toEqual([
      'price_list.create',
      'price_list.update',
      'price_list.delete',
    ]);
  });

  it('ignores drafts, cancelled screenings and screenings whose sales closed', async () => {
    const list = await created(chain(couple));
    for (const status of ['draft', 'cancelled']) {
      await db('showtimes')
        .where({ id: screeningId })
        .update(
          status === 'draft'
            ? { status, published_at: null }
            : { status, cancel_reason: 'other', cancelled_at: new Date() },
        );
      await patch(list.id, { seatPrices: [] }).expect(200);
      await patch(list.id, couple).expect(200);
      await db('showtimes').where({ id: screeningId }).update({
        status: 'published',
        published_at: new Date(),
        cancel_reason: null,
        cancelled_at: null,
      });
    }
    await remove(list.id).expect(409);
  });
});

describe('GET /admin/price-lists/:id', () => {
  it('returns 404 for an unknown list', async () => {
    const res = await request(app)
      .get(`/api/v1/admin/price-lists/${randomUUID()}`)
      .set('authorization', token)
      .expect(404);
    expect(code(res)).toBe('PRICE_LIST.NOT_FOUND');
  });
});

describe('GET /admin/price-lists', () => {
  it('filters by scope, cinema, active and a date inside the range', async () => {
    const cinema = makeCinemaRow();
    await db('cinemas').insert(cinema);
    const a = await created(chain());
    const b = await created(chain({ validFrom: '2099-02-01', validTo: null }));
    const c = await created(chain({ cinemaId: cinema.id, active: false }));

    const ids = async (query: string) =>
      (
        (
          await request(app)
            .get(`/api/v1/admin/price-lists?${query}`)
            .set('authorization', token)
            .expect(200)
        ).body as { data: { id: string }[] }
      ).data.map((row) => row.id);

    expect(await ids('')).toEqual([b.id, a.id, c.id]);
    expect(await ids('scope=chain')).toEqual([b.id, a.id]);
    expect(await ids(`cinemaId=${cinema.id}`)).toEqual([c.id]);
    expect(await ids('active=false')).toEqual([c.id]);
    expect(await ids('date=2099-01-31')).toEqual([a.id, c.id]);
    expect(await ids('date=2150-06-01')).toEqual([b.id]);
  });
});
