import { randomUUID } from 'node:crypto';
import type { Db } from '@repo/backend/database';
import { createCatalogFixture } from './catalog';

/**
 * Early seat-grid fixture shared with #130:
 * - Room has retired v1 layout attached to a published screening, plus a newer published v2 layout.
 * - v1 contains single (STANDARD), double (COUPLE), triple (TRIPLE), and inactive (broken) seats.
 */
export async function createScreeningSeatGridFixture(db: Db) {
  const catalog = await createCatalogFixture(db);
  await db('rooms').where({ id: catalog.roomId }).update({ status: 'active' });
  await db('movies').where({ id: catalog.movieId }).update({
    status: 'published',
    duration_minutes: 90,
    release_date: '2026-01-01',
    age_rating: 'T13',
    poster_url: 'https://img.example/p.jpg',
  });
  await db('seat_types')
    .insert([
      { code: 'STANDARD', name: 'Standard', width: 1, max_occupancy: 1 },
      { code: 'COUPLE', name: 'Couple', width: 2, max_occupancy: 2 },
      { code: 'TRIPLE', name: 'Triple', width: 3, max_occupancy: 3 },
    ])
    .onConflict('code')
    .ignore();

  const retiredLayoutId = catalog.layoutId;
  const newerLayoutId = randomUUID();
  await db('room_layouts')
    .where({ id: retiredLayoutId })
    .update({ status: 'retired', updated_at: db.fn.now() });
  await db('room_layouts').insert({
    id: newerLayoutId,
    room_id: catalog.roomId,
    version: 2,
    status: 'published',
    published_at: db.fn.now(),
    grid_rows: 6,
    grid_cols: 10,
  });

  const singleSeatId = randomUUID();
  const coupleSeatId = randomUUID();
  const tripleSeatId = randomUUID();
  const inactiveSeatId = randomUUID();
  const newerSeatId = randomUUID();

  await db('seats').insert([
    {
      id: singleSeatId,
      layout_id: retiredLayoutId,
      seat_type_code: 'STANDARD',
      row_label: 'A',
      column_number: 1,
      x: 0,
      y: 0,
      status: 'active',
    },
    {
      id: coupleSeatId,
      layout_id: retiredLayoutId,
      seat_type_code: 'COUPLE',
      row_label: 'A',
      column_number: 2,
      x: 1,
      y: 0,
      status: 'active',
    },
    {
      id: tripleSeatId,
      layout_id: retiredLayoutId,
      seat_type_code: 'TRIPLE',
      row_label: 'A',
      column_number: 3,
      x: 3,
      y: 0,
      status: 'active',
    },
    {
      id: inactiveSeatId,
      layout_id: retiredLayoutId,
      seat_type_code: 'STANDARD',
      row_label: 'B',
      column_number: 1,
      x: 0,
      y: 1,
      status: 'inactive',
    },
    {
      id: newerSeatId,
      layout_id: newerLayoutId,
      seat_type_code: 'STANDARD',
      row_label: 'A',
      column_number: 1,
      x: 0,
      y: 0,
      status: 'active',
    },
  ]);

  const showtimeId = randomUUID();
  const startAt = new Date('2099-01-01T12:00:00Z');
  await db('showtimes').insert({
    ...catalog.screening,
    id: showtimeId,
    layout_id: retiredLayoutId,
    status: 'published',
    published_at: db.fn.now(),
    sales_open_at: '2025-01-01',
    start_at: startAt,
    end_at: '2099-01-01T13:30:00Z',
    blocked_until: '2099-01-01T13:45:00Z',
    sales_close_at: startAt,
  });

  return {
    ...catalog,
    showtimeId,
    retiredLayoutId,
    newerLayoutId,
    seats: {
      singleSeatId,
      coupleSeatId,
      tripleSeatId,
      inactiveSeatId,
      newerSeatId,
    },
  };
}
