import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  SuccessResponse,
  type ChatCinema,
  type ChatMovie,
  type ChatShowtime,
} from '@repo/contracts';

import { showDateOf } from '@/tools/show-date';

export const MOVIE: ChatMovie = {
  id: '8eaa29a6-b4b0-4542-a0e1-d3d46bf2e93a',
  slug: 'inception',
  title: 'Inception',
  synopsis: `A thief enters dreams. ${'x'.repeat(300)}`,
  posterUrl: 'https://image.tmdb.org/inception.jpg',
  ageRating: 'T16',
  durationMinutes: 148,
  releaseDate: '2026-12-01',
  genres: ['Sci-Fi'],
  status: 'now_showing',
};

export const CINEMA: ChatCinema = {
  id: '8eaa29a6-b4b0-4542-a0e1-d3d46bf2e93b',
  slug: 'cinova-saigon',
  name: 'Cinova Sài Gòn',
  streetAddress: '12 Nguyễn Huệ',
  ward: 'Sài Gòn',
  province: 'TP. Hồ Chí Minh',
  phone: null,
};

export const SHOWTIME: ChatShowtime = {
  id: '8eaa29a6-b4b0-4542-a0e1-d3d46bf2e93c',
  startAt: '2026-12-25T12:20:00.000Z',
  endAt: '2026-12-25T14:48:00.000Z',
  salesOpenAt: '2026-12-22T22:00:00.000Z',
  orderCreationDeadline: '2026-12-25T12:25:00.000Z',
  cinema: CINEMA,
  movie: MOVIE,
  version: { dimension: '2D', experience: 'IMAX' },
};

export type CatalogData = Partial<{
  movies: unknown[];
  cinemas: unknown[];
  showtimes: unknown[];
  prices: unknown;
}>;

const FULL: Required<CatalogData> = {
  movies: [MOVIE],
  cinemas: [CINEMA],
  showtimes: [SHOWTIME],
  prices: { showtimeId: SHOWTIME.id, prices: [{ seatTypeCode: 'STANDARD', amount: 85_000 }] },
};

/** A core API that records the requested URLs. The prices of screening `cancelled` are gone. */
export async function startCatalog(data: CatalogData = {}, status = 200) {
  const urls: string[] = [];
  const server = createServer((req, res) => {
    urls.push(req.url ?? '');
    const isGone = req.url?.includes('/cancelled/');
    res.writeHead(isGone ? 404 : status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(SuccessResponse.of(answer({ ...FULL, ...data }, req.url ?? ''))));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { urls, baseUrl: `http://127.0.0.1:${port}/api/v1`, close: () => close(server) };
}

function answer(data: Required<CatalogData>, url: string): unknown {
  if (url.includes('/prices')) return data.prices;
  if (url.includes('/movies')) return data.movies;
  if (url.includes('/cinemas')) return data.cinemas;
  const day = new URL(url, 'http://core').searchParams.get('showDate');
  return data.showtimes.filter((show) => !day || !isShow(show) || showDateOf(show.startAt) === day);
}

function isShow(value: unknown): value is ChatShowtime {
  return typeof value === 'object' && value !== null && 'startAt' in value;
}

function close(server: Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}
