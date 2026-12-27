import { randomUUID } from 'node:crypto';
import { AdminApi } from './api';
import { businessDateOf, createMovie, createVenue, ensurePriceList } from './catalog';
import { e2eEnv } from './env';
import { readRunState } from './run-state';

const MINUTE = 60_000;
const START_STEP = 5 * MINUTE;

/** Doors open 60 minutes before the start, so tickets for this screening can be scanned at once. */
export const CHECK_IN_START_MINUTES = 45;

export function adminApi(): AdminApi {
  return AdminApi.withToken(e2eEnv().apiUrl, readRunState().adminToken!);
}

export const uniqueTag = () => randomUUID().slice(0, 8);
export const uniqueEmail = (name: string) => `e2e-${name}-${uniqueTag()}@example.com`;

interface Showtime {
  id: string;
  startAt: string;
}

/**
 * A draft screening with its own movie and cinema. Paid seats keep a screening from being
 * cancelled, so paid tests never share one and leave it behind.
 */
export async function createDraftScreening(startInMinutes: number) {
  const api = adminApi();
  const tag = uniqueTag();
  const { movie, version } = await createMovie(api, tag);
  const { cinema, room } = await createVenue(api, tag);
  const start = Math.ceil((Date.now() + startInMinutes * MINUTE) / START_STEP) * START_STEP;
  const showtime = await api.post<Showtime>('/admin/showtimes', {
    roomId: room.id,
    movieVersionId: version.id,
    startAt: new Date(start).toISOString(),
    salesOpenAt: new Date().toISOString(),
  });
  const showDate = businessDateOf(showtime.startAt);
  await ensurePriceList(api, cinema.id, showDate, tag);
  return { showtimeId: showtime.id, showDate, movie, cinema, room };
}

export async function createScreening(startInMinutes: number) {
  const screening = await createDraftScreening(startInMinutes);
  await adminApi().post(`/admin/showtimes/${screening.showtimeId}/publish`, {});
  return screening;
}
