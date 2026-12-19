import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { inspect } from 'node:util';
import axios from 'axios';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MovieException } from '@/modules/movies/movies.errors';
import { TmdbClient } from '@/modules/movies/model/tmdb.client';

const TOKEN = 'secret-tmdb-token-that-must-not-leak';

type Handler = (req: IncomingMessage, res: ServerResponse) => void;
let handler: Handler;
let requests: { url: string; authorization?: string }[];
let server: Server;
let baseURL: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    requests.push({ url: req.url ?? '', authorization: req.headers.authorization });
    handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/3`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  requests = [];
  handler = (_req, res) => json(res, 200, { page: 1, results: [], total_results: 0 });
});

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

/** The same settings TmdbClient uses, pointed at the local fake. */
function client(timeoutMs = 1000) {
  return new TmdbClient(
    { accessToken: TOKEN, timeoutMs },
    axios.create({
      baseURL,
      timeout: timeoutMs,
      maxRedirects: 0,
      headers: { Authorization: `Bearer ${TOKEN}` },
    }),
  );
}

async function failure(promise: Promise<unknown>): Promise<MovieException> {
  const error = await promise.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(error).toBeInstanceOf(MovieException);
  return error as MovieException;
}

describe('TmdbClient requests', () => {
  it('encodes the search text as one query parameter and sends the token in a header', async () => {
    await client().search('Dune & co?page=9#x /../movie/1', 2, 'en-US');

    expect(requests).toHaveLength(1);
    const url = new URL(requests[0]!.url, 'http://localhost');
    expect(url.pathname).toBe('/3/search/movie');
    expect(url.searchParams.get('query')).toBe('Dune & co?page=9#x /../movie/1');
    expect(url.searchParams.get('page')).toBe('2');
    expect(url.searchParams.get('language')).toBe('en-US');
    expect(url.searchParams.get('include_adult')).toBe('false');
    expect(url.searchParams.getAll('page')).toHaveLength(1);
    expect(requests[0]!.url).not.toContain(TOKEN);
    expect(requests[0]!.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('asks for credits and videos with the movie', async () => {
    handler = (_req, res) => json(res, 200, { id: 438631, title: 'Dune' });
    const movie = await client().movie(438631, 'vi-VN');

    const url = new URL(requests[0]!.url, 'http://localhost');
    expect(url.pathname).toBe('/3/movie/438631');
    expect(url.searchParams.get('append_to_response')).toBe('credits,videos');
    expect(url.searchParams.get('include_video_language')).toBe('vi,en,null');
    expect(movie).toMatchObject({ genres: [], credits: { cast: [], crew: [] } });
  });

  it('answers 503 MOVIE_IMPORT.NOT_CONFIGURED without a token and never calls out', async () => {
    const unconfigured = new TmdbClient({ accessToken: undefined, timeoutMs: 1000 });
    const error = await failure(unconfigured.search('Dune', 1, 'vi-VN'));
    expect(error.code).toBe('MOVIE_IMPORT.NOT_CONFIGURED');
    expect(requests).toHaveLength(0);
  });
});

describe('TmdbClient upstream errors', () => {
  it.each([
    [404, 'MOVIE_IMPORT.NOT_FOUND'],
    [429, 'MOVIE_IMPORT.UNAVAILABLE'],
    [503, 'MOVIE_IMPORT.UNAVAILABLE'],
    [500, 'MOVIE_IMPORT.BAD_GATEWAY'],
    [502, 'MOVIE_IMPORT.BAD_GATEWAY'],
    [401, 'MOVIE_IMPORT.BAD_GATEWAY'],
  ])('maps TMDB %i to %s without the upstream body', async (status, code) => {
    handler = (_req, res) =>
      json(res, status, { status_message: `upstream says ${TOKEN}`, status_code: 7 });

    const error = await failure(client().movie(1, 'vi-VN'));

    expect(error.code).toBe(code);
    expect(error.message).not.toContain('upstream says');
    expect(error.cause).toEqual({ upstream: 'tmdb', status });
  });

  it('maps a slow answer to 504 MOVIE_IMPORT.TIMEOUT', async () => {
    handler = (_req, res) => setTimeout(() => json(res, 200, {}), 500);
    const error = await failure(client(50).search('Dune', 1, 'vi-VN'));
    expect(error.code).toBe('MOVIE_IMPORT.TIMEOUT');
  });

  it('maps a dropped connection to 503 MOVIE_IMPORT.UNAVAILABLE', async () => {
    handler = (req) => req.socket.destroy();
    const error = await failure(client().search('Dune', 1, 'vi-VN'));
    expect(error.code).toBe('MOVIE_IMPORT.UNAVAILABLE');
  });

  it('maps an answer in another shape to 502 MOVIE_IMPORT.BAD_GATEWAY', async () => {
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<html>maintenance</html>');
    };
    const error = await failure(client().search('Dune', 1, 'vi-VN'));
    expect(error.code).toBe('MOVIE_IMPORT.BAD_GATEWAY');
  });

  it('does not follow redirects away from the TMDB host', async () => {
    handler = (_req, res) => {
      res.writeHead(302, { location: 'http://127.0.0.1:1/elsewhere' });
      res.end();
    };
    const error = await failure(client().search('Dune', 1, 'vi-VN'));
    expect(error.code).toBe('MOVIE_IMPORT.BAD_GATEWAY');
    expect(requests).toHaveLength(1);
  });

  it('keeps the token out of every error, its cause and what the logger would print', async () => {
    const cases: Handler[] = [
      (_req, res) => json(res, 500, { status_message: TOKEN }),
      (_req, res) => json(res, 401, { status_message: 'Invalid API key' }),
      (req) => req.socket.destroy(),
    ];
    for (const next of cases) {
      handler = next;
      const error = await failure(client().movie(1, 'vi-VN'));
      expect(inspect(error, { depth: 10 })).not.toContain(TOKEN);
      expect(JSON.stringify({ ...error, cause: error.cause })).not.toContain(TOKEN);
    }
  });
});
