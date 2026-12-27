import type { AdminApi } from './api';

export interface Movie {
  id: string;
  title: string;
  slug: string;
}
export interface MovieVersion {
  id: string;
  status: string;
}
export interface Cinema {
  id: string;
  name: string;
  status: string;
}
export interface Room {
  id: string;
  name: string;
  status: string;
  sellable: boolean;
  publishedLayout: { layoutId: string; seatCount?: number } | null;
}
interface PriceList {
  id: string;
  cinemaId: string | null;
  validFrom: string;
  validTo: string | null;
  active: boolean;
}
interface SeatType {
  code: string;
}
interface Layout {
  id: string;
  updatedAt: string;
}

const DAY = 86_400_000;

/** VN business date for a timestamp n days ahead. */
export function businessDate(inDays: number): string {
  return businessDateOf(new Date(Date.now() + inDays * DAY));
}

/** VN business date for an instant; before 05:00 VN belongs to the previous day. */
export function businessDateOf(instant: Date | string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
    new Date(new Date(instant).getTime() - 5 * 60 * 60_000),
  );
}

export const movieTitle = (tag: string) => `E2E Smoke Movie ${tag}`;
export const cinemaName = (tag: string) => `E2E Smoke Cinema ${tag}`;
export const slugify = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-');

export async function createMovie(
  api: AdminApi,
  tag: string,
): Promise<{ movie: Movie; version: MovieVersion }> {
  const movie = await api.post<Movie>('/admin/movies', {
    title: movieTitle(tag),
    slug: slugify(`e2e-smoke-movie-${tag}`),
    synopsis: `E2E ${tag} smoke fixture.`,
    durationMinutes: 100,
    releaseDate: businessDate(0),
    ageRating: 'T13',
    genres: ['Drama'],
    posterUrl: 'https://placehold.co/300x450.png',
    isFeatured: false,
  });
  // Publish requires an active version plus duration/release/age/poster to be set.
  const version = await api.post<MovieVersion>(`/admin/movies/${movie.id}/versions`, {
    dimension: '2D',
    experience: 'STANDARD',
    audioLanguageCode: 'en',
    status: 'active',
  });
  await api.post(`/admin/movies/${movie.id}/publish`, {});
  return { movie, version };
}

export async function createVenue(api: AdminApi, tag: string) {
  const cinema = await api.post<Cinema>('/admin/cinemas', {
    name: cinemaName(tag),
    slug: slugify(`e2e-smoke-cinema-${tag}`),
    streetAddress: `1 E2E ${tag}`,
    ward: 'E2E',
    province: 'E2E',
  });
  await api.patch(`/admin/cinemas/${cinema.id}`, { status: 'active' });

  const room = await api.post<Room>(`/admin/cinemas/${cinema.id}/rooms`, {
    code: `E2E${tag}`.slice(0, 50),
    name: `E2E Smoke Room ${tag}`,
    experiences: ['STANDARD'],
    supports3D: false,
  });

  // 5 x 8 STANDARD seats: runs long enough that picks stay clear of the orphan rule.
  const seats = [] as { x: number; y: number; seatTypeCode: string }[];
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 8; x++) seats.push({ x, y, seatTypeCode: 'STANDARD' });
  }
  const draft = await api.put<Layout>(`/admin/rooms/${room.id}/layout-draft`, {
    expectedDraftId: null,
    expectedUpdatedAt: null,
    gridRows: 5,
    gridCols: 8,
    seats,
  });
  await api.post<Layout>(`/admin/rooms/${room.id}/layout-draft/publish`, {
    expectedDraftId: draft.id,
    expectedUpdatedAt: draft.updatedAt,
  });
  await api.patch(`/admin/rooms/${room.id}`, { status: 'active' });
  return { cinema, room };
}

/** An active chain list, or a cinema list, covering the show date must exist; otherwise create one. */
export async function ensurePriceList(
  api: AdminApi,
  cinemaId: string,
  showDate: string,
  tag: string,
) {
  // A covering active list always wins: a second overlapping one would be rejected as OVERLAP.
  const lists = await api.list<PriceList>('/admin/price-lists?limit=100');
  const covers = (l: PriceList) =>
    l.active &&
    l.validFrom <= showDate &&
    (!l.validTo || l.validTo >= showDate) &&
    (l.cinemaId === null || l.cinemaId === cinemaId);
  if (lists.some(covers)) return null;
  const seatTypes = await api.list<SeatType>('/admin/seat-types?limit=100');
  const list = await api.post<PriceList>('/admin/price-lists', {
    name: `E2E prices ${tag}`,
    cinemaId: null,
    validFrom: showDate,
    validTo: showDate,
    active: true,
    seatPrices: seatTypes.map((t) => ({ seatTypeCode: t.code, amount: 90_000 })),
    dimensionSurcharges: [],
    experienceSurcharges: [],
    weekdaySurcharges: [],
  });
  return list.id;
}
