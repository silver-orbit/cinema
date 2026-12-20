import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as cinemas from '@/db/migrations/20261215000000_create_cinemas';
import * as movies from '@/db/migrations/20261215000100_create_movies_and_showtimes';
import * as users from '@/db/migrations/20261129000000_create_users';
import * as auth from '@/db/migrations/20261206000000_add_auth';
import { createCatalogFixture } from '@test/support/factories/catalog';
import { testDatabase, useTestDb } from '@test/support/database';
import { makeUserRow } from '@test/support/factories/users';

const { db } = useTestDb();

describe('catalog constraints', () => {
  it('reports conflicting catalog tables before changing existing data', async () => {
    const { roomId } = await createCatalogFixture(db);
    await expect(db.transaction(cinemas.up)).rejects.toThrow(
      /Catalog tables already exist in schema .+: .*cinemas, .*showtimes/,
    );
    expect(await db('rooms').pluck('id')).toEqual([roomId]);
  });

  it('validates room capabilities and releases the room code only after closure', async () => {
    const { cinemaId, roomId } = await createCatalogFixture(db);
    const room = { cinema_id: cinemaId, name: 'New room', code: 'A' };
    await db('rooms').where({ id: roomId }).update({ status: 'inactive' });
    await expect(db('rooms').insert(room)).rejects.toMatchObject({ code: '23505' });
    await db('rooms').where({ id: roomId }).update({ status: 'closed' });
    for (const experiences of [[], ['IMAX', 'IMAX'], ['UNKNOWN'], ['STANDARD', null]]) {
      await expect(db('rooms').insert({ ...room, experiences })).rejects.toMatchObject({
        code: '23514',
      });
    }
    await db('rooms').insert({ ...room, experiences: ['STANDARD', 'IMAX'] });
  });

  it('stores ordered genre names directly on movies and rejects malformed arrays', async () => {
    await db('movies').insert({ title: 'Draft', slug: 'draft' });
    expect(await db('movies').first('genres')).toEqual({ genres: [] });
    const genres = ['Sci-Fi', 'Action'];
    await db('movies').update({ genres });
    expect(await db('movies').first('genres')).toEqual({ genres });
    for (const invalid of [['Action', 'Action'], [''], [null], [['Drama']]]) {
      await expect(db('movies').update({ genres: invalid })).rejects.toMatchObject({
        code: '23514',
      });
    }
  });

  it('distinguishes subtitle languages but rejects a second version with null subtitles', async () => {
    const { version } = await createCatalogFixture(db);
    await db('movie_versions').insert({ ...version, subtitle_language_code: 'vi' });
    await expect(db('movie_versions').insert(version)).rejects.toMatchObject({ code: '23505' });
    await expect(db('movies').update({ status: 'published' })).rejects.toMatchObject({
      code: '23514',
    });
  });

  it('rejects mismatched pairs even when each id exists', async () => {
    const { screening, cinemaId } = await createCatalogFixture(db);
    const otherCinema = randomUUID();
    const otherRoom = randomUUID();
    const otherMovie = randomUUID();
    await db('cinemas').insert({
      id: otherCinema,
      name: 'Other',
      slug: 'other',
      street_address: '2',
      ward: 'C',
      province: 'D',
    });
    await db('rooms').insert({ id: otherRoom, cinema_id: cinemaId, code: 'B', name: 'Other' });
    await db('movies').insert({ id: otherMovie, title: 'Other', slug: 'other' });
    for (const mismatch of [
      { cinema_id: otherCinema },
      { room_id: otherRoom },
      { movie_id: otherMovie },
    ]) {
      await expect(db('showtimes').insert({ ...screening, ...mismatch })).rejects.toMatchObject({
        code: '23503',
      });
    }
  });

  it('generates the business date on both sides of 05:00 in Vietnam', async () => {
    const { screening } = await createCatalogFixture(db);
    await db.transaction(async (trx) => {
      await trx.raw("SET LOCAL TIME ZONE 'America/New_York'");
      expect(await trx('showtimes').insert(screening).returning('show_date')).toEqual([
        { show_date: '2026-12-20' },
      ]);
      expect(
        await trx('showtimes')
          .update({ start_at: '2026-12-21T05:00:00+07:00', end_at: '2026-12-21T06:30:00+07:00' })
          .returning('show_date'),
      ).toEqual([{ show_date: '2026-12-21' }]);
    });
  });

  it('includes preroll and the duration snapshot in the exact end time', async () => {
    const { screening } = await createCatalogFixture(db);
    const draft = { ...screening, preroll_minutes: 10 };
    await expect(db('showtimes').insert(draft)).rejects.toMatchObject({
      code: '23514',
      constraint: 'showtimes_end_time_check',
    });
    await db('showtimes').insert({ ...draft, end_at: '2026-12-21T06:39:59+07:00' });
    await expect(db('showtimes').update({ duration_minutes: 91 })).rejects.toMatchObject({
      code: '23514',
      constraint: 'showtimes_end_time_check',
    });
  });

  it('rejects impossible sales windows, including on drafts', async () => {
    const { screening } = await createCatalogFixture(db);
    for (const invalid of [
      { sales_close_at: screening.blocked_until },
      { sales_open_at: screening.start_at },
      { sales_open_at: screening.start_at, sales_close_at: '2026-12-21T04:30:00+07:00' },
      { status: 'published', published_at: db.fn.now() },
    ]) {
      await expect(db('showtimes').insert({ ...screening, ...invalid })).rejects.toMatchObject({
        code: '23514',
      });
    }
  });

  it('arbitrates competing writes, respects cleanup and frees cancelled slots', async () => {
    const { screening } = await createCatalogFixture(db);
    const writes = await Promise.allSettled([
      db('showtimes').insert(screening),
      db('showtimes').insert(screening),
    ]);
    expect(writes.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(writes.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { code: '23P01' },
    });
    const next = {
      ...screening,
      start_at: screening.blocked_until,
      sales_close_at: screening.blocked_until,
      end_at: '2026-12-21T08:15:00+07:00',
      blocked_until: '2026-12-21T08:30:00+07:00',
    };
    await expect(
      db('showtimes').insert({
        ...next,
        start_at: screening.end_at,
        end_at: '2026-12-21T07:59:59+07:00',
      }),
    ).rejects.toMatchObject({ code: '23P01' });
    await db('showtimes').insert(next);
    await db('showtimes')
      .where({ start_at: screening.start_at })
      .update({ status: 'cancelled', cancel_reason: 'Maintenance', cancelled_at: db.fn.now() });
    await db('showtimes').insert(screening);
  });

  it('isolates active price lists by scope and includes both business date boundaries', async () => {
    const { cinemaId } = await createCatalogFixture(db);
    const period = { name: 'December', valid_from: '2026-12-01', valid_to: '2026-12-31' };
    const next = { name: 'January onward', valid_from: '2027-01-01' };
    for (const cinema_id of [null, cinemaId]) {
      await db('price_lists').insert({ ...period, cinema_id });
      await db('price_lists').insert({ ...next, cinema_id });
      await expect(
        db('price_lists').insert({ ...period, cinema_id, valid_from: '2026-12-31' }),
      ).rejects.toMatchObject({ code: '23P01' });
      const id = randomUUID();
      await db('price_lists').insert({
        ...next,
        id,
        cinema_id,
        active: false,
        valid_from: '2028-01-01',
      });
      await expect(db('price_lists').where({ id }).update({ active: true })).rejects.toMatchObject({
        code: '23P01',
      });
    }
    const other = randomUUID();
    await db('cinemas').insert({
      id: other,
      name: 'Other',
      slug: 'other',
      street_address: 'A',
      ward: 'B',
      province: 'C',
    });
    await db('price_lists').insert({ ...period, cinema_id: other });
    await expect(
      db('price_lists').insert({ ...period, active: false, valid_to: '2026-11-30' }),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('allows zero overrides and validates each component independently', async () => {
    await createCatalogFixture(db);
    const id = randomUUID();
    await db('price_lists').insert({ id, name: 'Chain', valid_from: '2026-12-01' });
    const components = [
      ['seat_prices', 'seat_type_code', 'COUPLE', 'UNKNOWN', '23503'],
      ['dimension_surcharges', 'dimension', '3D', '4D', '23514'],
      ['experience_surcharges', 'experience', 'IMAX', 'UNKNOWN', '23514'],
      ['weekday_surcharges', 'weekday', 7, 8, '23514'],
    ] as const;
    for (const [table, key, value, invalid, code] of components) {
      const row = { price_list_id: id, [key]: value, amount: 0 };
      await db(table).insert(row);
      await expect(db(table).insert(row)).rejects.toMatchObject({ code: '23505' });
      await expect(db(table).update({ amount: -1 })).rejects.toMatchObject({ code: '23514' });
      await expect(db(table).insert({ ...row, [key]: invalid })).rejects.toMatchObject({ code });
    }
    await db('price_lists').where({ id }).delete();
    for (const [table] of components) expect(await db(table).select()).toEqual([]);
  });
});

describe('catalog upgrade', () => {
  const { db, schema } = testDatabase();
  it('rolls back and reapplies both migrations over existing Sprint 1 data', async () => {
    await db.raw('CREATE SCHEMA ??', [schema]);
    await db.transaction(users.up);
    await db.transaction(auth.up);
    const user = makeUserRow();
    await db('users').insert(user);
    await db.transaction(cinemas.up);
    await db.transaction(movies.up);
    await db.transaction(movies.down);
    await db.transaction(cinemas.down);
    await db.transaction(cinemas.up);
    await db.transaction(movies.up);
    expect(await db('users').where({ id: user.id }).first()).toMatchObject(user);
    expect(await db('seat_types').orderBy('code').pluck('code')).toEqual([
      'COUPLE',
      'STANDARD',
      'VIP',
    ]);
  });
});
