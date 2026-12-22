import { AdminApi, ApiError } from './api';
import { e2eEnv } from './env';
import { writeRunState, type RunState } from './run-state';

interface Movie {
  id: string;
  title: string;
  slug: string;
}
interface MovieVersion {
  id: string;
  status: string;
}
interface Cinema {
  id: string;
  name: string;
  status: string;
}
interface Room {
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
interface Concession {
  id: string;
  name: string;
  status?: string;
}
interface Showtime {
  id: string;
  status: string;
  showDate: string;
  startAt: string;
}
interface Layout {
  id: string;
  updatedAt: string;
}

const DAY = 86_400_000;
/** Skips fixture reuse: creates a run-tagged fixture set that teardown retires afterwards. */
const FRESH = process.env.E2E_FRESH_FIXTURES === '1';

/** VN business date for a timestamp n days ahead. */
function businessDate(inDays: number): string {
  return businessDateOf(new Date(Date.now() + inDays * DAY));
}

/** VN business date for an instant; before 05:00 VN belongs to the previous day. */
function businessDateOf(instant: Date | string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
    new Date(new Date(instant).getTime() - 5 * 60 * 60_000),
  );
}

/** Start time a few days ahead, rounded up to a 5-minute mark. */
function startAt(): Date {
  const t = new Date(Date.now() + 3 * DAY);
  t.setMinutes(Math.ceil(t.getMinutes() / 5) * 5, 0, 0);
  return t;
}

const slugify = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-');

// ---- fixtures: find-or-create through the admin API ---------------------------

async function createMovie(
  api: AdminApi,
  tag: string,
): Promise<{ movie: Movie; version: MovieVersion }> {
  const movie = await api.post<Movie>('/admin/movies', {
    title: `E2E Smoke Movie ${tag}`,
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

async function pickVersion(api: AdminApi, tag: string) {
  if (!FRESH) {
    const movies = await api.list<Movie>('/admin/movies?status=published&limit=50');
    for (const movie of movies) {
      const versions = await api.list<MovieVersion>(
        `/admin/movies/${movie.id}/versions?status=active&limit=5`,
      );
      if (versions[0]) return { movie, version: versions[0], created: false };
    }
  }
  const created = await createMovie(api, tag);
  return { ...created, created: true };
}

async function listConcessions(apiUrl: string, cinemaId: string): Promise<Concession[]> {
  const res = await fetch(`${apiUrl}/catalog/cinemas/${cinemaId}/concessions?limit=10`);
  const body = (await res.json()) as { data?: Concession[] | { items?: Concession[] } };
  return Array.isArray(body.data) ? body.data : (body.data?.items ?? []);
}

async function createVenue(api: AdminApi, apiUrl: string, tag: string) {
  const cinema = await api.post<Cinema>('/admin/cinemas', {
    name: `E2E Smoke Cinema ${tag}`,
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
  return { cinema, room, concessions: [] as Concession[] };
}

async function ensureConcession(api: AdminApi, apiUrl: string, cinema: Cinema, tag: string) {
  const existing = await listConcessions(apiUrl, cinema.id);
  if (existing.length > 0) return existing;
  const concession = await api.post<Concession>('/admin/concessions', {
    code: slugify(`e2e-snack-${tag}`).toUpperCase(),
    name: `E2E Snack ${tag}`,
    type: 'food',
    price: 30_000,
  });
  await api.put(`/admin/cinemas/${cinema.id}/concessions/${concession.id}`, {
    active: true,
    priceOverride: null,
  });
  return [concession];
}

async function pickRoom(api: AdminApi, apiUrl: string, tag: string) {
  if (!FRESH) {
    const cinemas = await api.list<Cinema>('/admin/cinemas?limit=50');
    let fallback: { cinema: Cinema; room: Room; concessions: Concession[] } | null = null;
    for (const cinema of cinemas) {
      const rooms = await api.list<Room>(`/admin/cinemas/${cinema.id}/rooms?limit=50`);
      const concessions = await listConcessions(apiUrl, cinema.id);
      // Prefer a cinema with concessions and a room big enough that held seats can't starve the run.
      const seatCountOf = (r: Room) =>
        (r.publishedLayout as { seatCount?: number } | null)?.seatCount ?? 0;
      const room = rooms
        .filter((r) => r.status === 'active' && r.sellable && r.publishedLayout)
        .sort((a, b) => seatCountOf(b) - seatCountOf(a))[0];
      if (!room) continue;
      const seatCount = seatCountOf(room);
      if (concessions.length > 0 && seatCount >= 10)
        return { cinema, room, concessions, created: false };
      fallback ??= { cinema, room, concessions };
    }
    if (fallback) {
      const concessions = await ensureConcession(api, apiUrl, fallback.cinema, tag);
      return { ...fallback, concessions, created: false };
    }
  }
  const venue = await createVenue(api, apiUrl, tag);
  const concessions = await ensureConcession(api, apiUrl, venue.cinema, tag);
  return { ...venue, concessions, created: true };
}

/** An active chain list, or a cinema list, covering the show date must exist; otherwise create one. */
async function ensurePriceList(api: AdminApi, cinemaId: string, showDate: string, tag: string) {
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

export default async function globalSetup() {
  const env = e2eEnv();
  const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const tag = FRESH ? runId : 'Smoke';
  const api = await AdminApi.login(env.apiUrl, env.adminEmail, env.adminPassword);

  const { movie, version, created: movieCreated } = await pickVersion(api, tag);
  const { cinema, room, concessions, created: venueCreated } = await pickRoom(api, env.apiUrl, tag);
  const start = startAt();

  // Showtimes an aborted run left behind can occupy the target slot; nudge forward and retry.
  const createShowtime = async (startAt: Date): Promise<Showtime> => {
    for (let attempt = 0; ; attempt++) {
      try {
        const created = await api.post<Showtime>('/admin/showtimes', {
          roomId: room.id,
          movieVersionId: version.id,
          startAt: startAt.toISOString(),
          salesOpenAt: new Date().toISOString(),
        });
        return await api.post<Showtime>(`/admin/showtimes/${created.id}/publish`, {});
      } catch (error) {
        const conflict = error instanceof ApiError && error.code === 'SHOWTIME.SCHEDULE_CONFLICT';
        if (!conflict || attempt >= 4) throw error;
        startAt = new Date(startAt.getTime() + 2 * 60 * 60_000);
      }
    }
  };
  const published = await createShowtime(start);

  // Second non-overlapping showtime for the sales-close-cap test; SQL shifts its
  // sales close so HTTP alone never has to produce a near-term deadline.
  const capStart = new Date(start.getTime() + 4 * 60 * 60_000);
  const capPublished = await createShowtime(capStart);

  // Cover the real show dates — nudged showtimes can land on different VN days.
  const showDates = [
    ...new Set([published.startAt, capPublished.startAt].map((d) => businessDateOf(d))),
  ];
  const priceListIds: string[] = [];
  for (const date of showDates) {
    const id = await ensurePriceList(api, cinema.id, date, `${tag} ${date}`);
    if (id) priceListIds.push(id);
  }

  const concession = concessions[0] ?? null;
  const timeLabel = (iso: string) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso));

  const state: RunState = {
    runId,
    adminToken: api.token,
    showtimeId: published.id,
    showtimeStatus: published.status,
    showDate: businessDateOf(published.startAt),
    startAt: published.startAt,
    startTimeLabel: timeLabel(published.startAt),
    capShowtimeId: capPublished.id,
    capShowtimeStatus: capPublished.status,
    capStartAt: capPublished.startAt,
    capStartTimeLabel: timeLabel(capPublished.startAt),
    movieSlug: movie.slug,
    movieTitle: movie.title,
    cinemaId: cinema.id,
    cinemaName: cinema.name,
    roomName: room.name,
    concessionId: concession?.id ?? null,
    concessionName: concession?.name ?? null,
    createdFixtures: FRESH
      ? {
          movieId: movieCreated ? movie.id : undefined,
          cinemaId: venueCreated ? cinema.id : undefined,
          roomId: venueCreated ? room.id : undefined,
          concessionId: concession?.id,
          priceListIds: priceListIds.length ? priceListIds : undefined,
        }
      : { priceListIds: priceListIds.length ? priceListIds : undefined },
    orders: [],
  };
  writeRunState(state);
  console.log(`[e2e seed] run ${runId}: showtime ${published.id} (${movie.title} @ ${room.name})`);
}
