import { ErrorResponse, SuccessResponse } from '@repo/contracts';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Scene } from './scenes';
import { pricesOf } from './showtimes';

const LOCAL_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  hour: '2-digit',
  minute: '2-digit',
});
const DAY_MINUTES = 24 * 60;
const DAY_START_MINUTES = 5 * 60;
/** The catalog lists a screening until sales close, after its last new order. */
const SALES_CLOSE_MS = 15 * 60_000;

/** The public catalog of the core API over fixed data, with the same filters and refusals. */
export async function startCatalogServer(scene: Scene) {
  const server = createServer((req, res) => {
    const { status, body } = route(new URL(req.url ?? '/', 'http://core'), scene);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

type Answer = { status: number; body: unknown };

function route({ pathname, searchParams }: URL, scene: Scene): Answer {
  const limit = Number(searchParams.get('limit') ?? 20);
  const priced = /^\/catalog\/showtimes\/([^/]+)\/prices$/.exec(pathname);
  if (priced) {
    const showtime = scene.showtimes.find(({ id }) => id === priced[1]);
    if (!showtime) return refuse(404, 'SHOWTIME.NOT_FOUND', 'Showtime not found');
    return accept({ showtimeId: showtime.id, prices: pricesOf(showtime) });
  }
  switch (pathname) {
    case '/catalog/movies':
      return accept(listMovies(searchParams, scene).slice(0, limit));
    case '/catalog/cinemas':
      return accept(scene.cinemas.slice(0, limit));
    case '/catalog/showtimes':
      if (!isTimeRangeValid(searchParams)) {
        return refuse(400, 'VALIDATION', 'timeFrom must come before timeTo');
      }
      return accept(listShowtimes(searchParams, scene).slice(0, limit));
    default:
      return refuse(404, 'NOT_FOUND', 'Route not found');
  }
}

function accept(data: unknown): Answer {
  return { status: 200, body: SuccessResponse.of(data) };
}

function refuse(status: number, code: string, message: string): Answer {
  return { status, body: new ErrorResponse(code, message) };
}

function listMovies(query: URLSearchParams, { movies }: Scene) {
  const [genre, status] = [query.get('genre'), query.get('status')];
  return movies.filter(
    (movie) => (!genre || movie.genres.includes(genre)) && (!status || movie.status === status),
  );
}

function listShowtimes(query: URLSearchParams, { showtimes, now }: Scene) {
  const matches = (name: string, value: string) => (query.get(name) ?? value) === value;
  const from = minutesIntoDay(query.get('timeFrom')) ?? 0;
  const to = endOfRange(query);
  return showtimes
    .filter((show) => {
      const minute = minutesIntoDay(LOCAL_TIME.format(new Date(show.startAt)))!;
      return (
        Date.parse(show.startAt) + SALES_CLOSE_MS > now.getTime() &&
        matches('showDate', show.showDate) &&
        matches('movieId', show.movie.id) &&
        matches('cinemaId', show.cinema.id) &&
        matches('experience', show.version.experience) &&
        matches('dimension', show.version.dimension) &&
        minute >= from &&
        minute < to
      );
    })
    .toSorted((a, b) => a.startAt.localeCompare(b.startAt));
}

function isTimeRangeValid(query: URLSearchParams): boolean {
  const from = minutesIntoDay(query.get('timeFrom'));
  return from === undefined || from < endOfRange(query);
}

/** 05:00 as an end means the end of the day. */
function endOfRange(query: URLSearchParams): number {
  return minutesIntoDay(query.get('timeTo')) || DAY_MINUTES;
}

function minutesIntoDay(time: string | null): number | undefined {
  if (!time) return undefined;
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return (hours * 60 + minutes - DAY_START_MINUTES + DAY_MINUTES) % DAY_MINUTES;
}
