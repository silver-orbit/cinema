import type { CreateShowtimeRequest, Room, ShowtimeSchedule as Show } from '@/api/generated/model';
import { messageForCode } from '@/api/errors';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import { i18n, tKey } from '@/i18n';
import { availableActions, STATE_NAMES } from './showtime-actions';
import { toVnTime, vnLocalToIso } from './showtime.schema';

export const LIMIT = 100;
export const DAY = 86_400_000;
export const shift = (date: string, days: number) =>
  new Date(Date.parse(date) + DAY * days).toISOString().slice(0, 10);
export const monday = (date: string) => shift(date, -((new Date(date).getUTCDay() + 6) % 7));
export const dayStart = (date: string) => Date.parse(vnLocalToIso(date, '05:00'));
export const slot = (date: string, fraction: number) =>
  new Date(
    dayStart(date) + Math.max(0, Math.min(287, Math.round(fraction * 288))) * 300000,
  ).toISOString();

type Page<T> = { data: T[]; meta: { page: number; total: number; totalPages: number } };
export async function allPages<T extends { id: string }>(load: (page: number) => Promise<Page<T>>) {
  const first = await load(1);
  const { totalPages, total } = first.meta;
  const rows = new Map<string, T>();
  for (let page = 1; page <= Math.max(1, totalPages); page++) {
    const result = page === 1 ? first : await load(page);
    if (
      result.meta.page !== page ||
      result.meta.total !== total ||
      result.meta.totalPages !== totalPages
    )
      throw new Error('Schedule changed during loading.');
    for (const row of result.data) {
      if (rows.has(row.id)) throw new Error('Duplicate page results.');
      rows.set(row.id, row);
    }
  }
  if (rows.size !== total) throw new Error('Incomplete schedule.');
  return [...rows.values()];
}

export function supports(room: Room, version: Show['version']) {
  return (
    room.status === 'active' &&
    room.sellable &&
    room.publishedLayout &&
    room.experiences.includes(version.experience) &&
    (version.dimension !== '3D' || room.supports3D)
  );
}

export function place(
  row: Omit<
    Show,
    | 'roomId'
    | 'room'
    | 'layoutId'
    | 'layoutVersion'
    | 'startAt'
    | 'showDate'
    | 'endAt'
    | 'blockedUntil'
    | 'salesCloseAt'
  >,
  room: Room,
  startAt: string,
): Show {
  const start = Date.parse(startAt);
  const end = start + (row.durationMinutes + row.prerollMinutes) * 60000;
  return {
    ...row,
    roomId: room.id,
    room: { id: room.id, name: room.name },
    layoutId: room.publishedLayout?.layoutId ?? '',
    layoutVersion: room.publishedLayout?.version ?? 0,
    startAt,
    showDate: businessToday(new Date(start)),
    endAt: new Date(end).toISOString(),
    blockedUntil: new Date(end + 900000).toISOString(),
    salesCloseAt: new Date(Math.min(end, start + 900000)).toISOString(),
  };
}

export function conflict(row: Show, others: Show[], now = Date.now()) {
  const start = Date.parse(row.startAt);
  if (start <= now) return i18n.t('Choose a future time.', { ns: 'admin' });
  if (start % 300000 !== 0) return i18n.t('Start on a five-minute mark.', { ns: 'admin' });
  if (row.salesOpenAt && Date.parse(row.salesOpenAt) >= start)
    return i18n.t('Sales must open before the screening.', { ns: 'admin' });
  const active = others.filter(
    (s) => s.id !== row.id && s.cinemaId === row.cinemaId && s.status !== 'cancelled',
  );
  const overlap = active.find(
    (s) =>
      s.roomId === row.roomId &&
      start < Date.parse(s.blockedUntil) &&
      Date.parse(s.startAt) < Date.parse(row.blockedUntil),
  );
  if (overlap)
    return i18n.t('{{title}} occupies this room {{from}} to {{to}} including cleanup.', {
      ns: 'admin',
      title: overlap.movie.title,
      from: toVnTime(overlap.startAt),
      to: toVnTime(overlap.blockedUntil),
    });
  if (
    active.some((s) => s.movieVersionId === row.movieVersionId && Date.parse(s.startAt) === start)
  )
    return i18n.t('This version already starts at this cinema at that time.', { ns: 'admin' });
}

export type Action = 'create' | 'publish' | 'cancel' | 'delete';
const ACTION_VERBS: Record<Exclude<Action, 'create'>, string> = {
  publish: tKey('publish', 'admin'),
  cancel: tKey('cancel', 'admin'),
  delete: tKey('delete', 'admin'),
};
export type Request =
  | { action: 'create'; body: { items: CreateShowtimeRequest[] } }
  | { action: 'publish' | 'delete'; body: { ids: string[] } }
  | { action: 'cancel'; body: { ids: string[]; reason: string; note: string | null } };

export function requestFor(action: Action, rows: Show[], reason: string, note: string): Request {
  const ids = rows.map((s) => s.id);
  if (
    !ids.length ||
    ids.length > LIMIT ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id))
  )
    throw new Error('Choose 1 to 100 unique screenings.');
  if (action === 'create')
    return {
      action,
      body: {
        items: rows.map(({ roomId, movieVersionId, startAt, prerollMinutes, salesOpenAt }) => ({
          roomId,
          movieVersionId,
          startAt,
          prerollMinutes,
          salesOpenAt,
        })),
      },
    };
  if (action === 'cancel') {
    if (!reason.trim()) throw new Error('Enter a cancellation reason.');
    return { action, body: { ids, reason: reason.trim(), note: note.trim() || null } };
  }
  return { action, body: { ids } };
}

/** The same screening is already in the schedule, for example after a lost response. */
export function alreadySaved(row: Show, saved: Show[]) {
  return saved.some(
    (s) =>
      s.status !== 'cancelled' &&
      s.roomId === row.roomId &&
      s.movieVersionId === row.movieVersionId &&
      Date.parse(s.startAt) === Date.parse(row.startAt),
  );
}

export function validateBatch(action: Action, rows: Show[], saved: Show[], now = Date.now()) {
  const errors = new Map<string, string>();
  for (const row of rows) {
    const issue =
      action === 'create'
        ? alreadySaved(row, saved)
          ? i18n.t('This screening already exists. Remove it from this batch.', { ns: 'admin' })
          : conflict(row, [...saved, ...rows], now)
        : !availableActions(row, now).includes(action)
          ? i18n.t('Cannot {{action}} this {{status}} screening at this time.', {
              ns: 'admin',
              action: i18n.t(ACTION_VERBS[action], { ns: 'admin' }),
              status: i18n.t(STATE_NAMES[row.status], { ns: 'admin' }),
            })
          : null;
    if (issue) errors.set(row.id, issue);
  }
  return errors;
}

export function rowErrors(
  details: { field?: string; resourceId?: string; code?: string; message: string }[],
  submitted: Show[],
) {
  const errors = new Map<string, string>();
  for (const detail of details) {
    const index = detail.field?.match(/^(?:items|ids)\.(\d+)(?:\.|$)/)?.[1];
    const id = index !== undefined ? submitted[Number(index)]?.id : detail.resourceId;
    const message = messageForCode(detail.code) ?? detail.message;
    if (id) errors.set(id, [errors.get(id), message].filter(Boolean).join(' '));
  }
  return errors;
}
