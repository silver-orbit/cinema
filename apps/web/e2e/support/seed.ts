import { AdminApi, ApiError } from './api';
import {
  businessDateOf,
  cinemaName,
  createMovie,
  createVenue,
  ensurePriceList,
  movieTitle,
  slugify,
  type Cinema,
  type Movie,
  type MovieVersion,
  type Room,
} from './catalog';
import { e2eEnv } from './env';
import { resetRateLimits } from './redis';
import { writeRunState, type RunState } from './run-state';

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
const DAY = 86_400_000;
/** Skips fixture reuse: creates a run-tagged fixture set that teardown retires afterwards. */
const FRESH = process.env.E2E_FRESH_FIXTURES === '1';

/** Start time a few days ahead, rounded up to a 5-minute mark. */
function startAt(): Date {
  const t = new Date(Date.now() + 3 * DAY);
  t.setMinutes(Math.ceil(t.getMinutes() / 5) * 5, 0, 0);
  return t;
}

// ---- fixtures: find-or-create through the admin API ---------------------------

/**
 * Reuses only what an earlier run created. The demo catalog has a full schedule in every room, so
 * borrowing from it would leave no free slot at most hours.
 */
async function pickVersion(api: AdminApi, tag: string) {
  if (!FRESH) {
    const movies = await api.list<Movie>(
      `/admin/movies?status=published&limit=50&q=${encodeURIComponent(movieTitle(tag))}`,
    );
    const movie = movies.find((m) => m.title === movieTitle(tag));
    const [version] = movie
      ? await api.list<MovieVersion>(`/admin/movies/${movie.id}/versions?status=active&limit=5`)
      : [];
    if (movie && version) return { movie, version, created: false };
  }
  const created = await createMovie(api, tag);
  return { ...created, created: true };
}

async function listConcessions(apiUrl: string, cinemaId: string): Promise<Concession[]> {
  const res = await fetch(`${apiUrl}/catalog/cinemas/${cinemaId}/concessions?limit=10`);
  const body = (await res.json()) as { data?: Concession[] | { items?: Concession[] } };
  return Array.isArray(body.data) ? body.data : (body.data?.items ?? []);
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
    const cinemas = await api.list<Cinema>(
      `/admin/cinemas?limit=100&q=${encodeURIComponent(cinemaName(tag))}`,
    );
    const cinema = cinemas.find((c) => c.name === cinemaName(tag) && c.status === 'active');
    const rooms = cinema ? await api.list<Room>(`/admin/cinemas/${cinema.id}/rooms?limit=50`) : [];
    const room = rooms.find((r) => r.status === 'active' && r.sellable && r.publishedLayout);
    if (cinema && room) {
      const concessions = await ensureConcession(api, apiUrl, cinema, tag);
      return { cinema, room, concessions, created: false };
    }
  }
  const venue = await createVenue(api, tag);
  const concessions = await ensureConcession(api, apiUrl, venue.cinema, tag);
  return { ...venue, concessions, created: true };
}

export default async function globalSetup() {
  const env = e2eEnv();
  const runId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const tag = FRESH ? runId : 'Smoke';
  await resetRateLimits();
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
