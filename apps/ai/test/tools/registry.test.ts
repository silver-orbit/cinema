import { chatShowtimeSchema } from '@repo/contracts';
import type { ToolSet } from 'ai';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { CatalogClient } from '@/clients/catalog.client';
import { CardDeck } from '@/memory';
import { createToolRegistry } from '@/tools';
import { MOVIE, SHOWTIME, startCatalog, type CatalogData } from '../support/catalog';

type Result = { items: Record<string, unknown>[]; note?: string };

describe('tool registry', () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(() => close?.());

  async function setup(data?: CatalogData) {
    const { baseUrl, urls, close: stop } = await startCatalog(data);
    close = stop;
    const tools: ToolSet = createToolRegistry({
      catalog: new CatalogClient(baseUrl),
      deck: new CardDeck(),
    });
    const call = async (name: string, input: object) =>
      (await tools[name]!.execute!(input, {} as never)) as Result;
    const seenByModel = async (name: string, output: Result) =>
      JSON.stringify(await tools[name]!.toModelOutput!({ output } as never));
    const accepts = (name: string, input: object) =>
      (tools[name]!.inputSchema as z.ZodType).safeParse(input).success;
    return { tools, call, seenByModel, accepts, urls };
  }

  it('only reads the public catalog', async () => {
    const { tools } = await setup();
    expect(Object.keys(tools)).toEqual(['findMovies', 'findCinemas', 'findShowtimes', 'getPrices']);
  });

  it('finds a movie without accents or perfect spelling', async () => {
    const { call } = await setup();
    expect((await call('findMovies', { title: 'incepton' })).items).toEqual([
      { ref: 'm1', ...MOVIE },
    ]);
  });

  it('gives the model a short version without ids or images', async () => {
    const { call, seenByModel } = await setup();
    const seen = await seenByModel('findMovies', await call('findMovies', {}));
    expect(seen).toContain('"ref":"m1"');
    expect(seen).not.toContain(MOVIE.id);
    expect(seen).not.toContain('tmdb');
    expect(seen.length).toBeLessThan(400);
  });

  it('says when a list is cut', async () => {
    const movies = Array.from({ length: 15 }, (_, i) => ({ ...MOVIE, id: `movie-${i}` }));
    const { call } = await setup({ movies });
    const { items, note } = await call('findMovies', {});
    expect(items).toHaveLength(12);
    expect(note).toBe('15 movies match, only 12 are listed.');
  });

  it('turns names into ids for the showtime query', async () => {
    const { call, urls } = await setup();
    const input = { date: '2026-12-25', movie: 'inception', place: 'sai gon', timeFrom: '18:00' };

    const { items } = await call('findShowtimes', input);

    expect(items).toEqual([{ ref: 's1', ...chatShowtimeSchema.parse(SHOWTIME) }]);
    const query = new URL(
      urls.find((url) => url.includes('/showtimes'))!,
      'http://core',
    );
    expect(Object.fromEntries(query.searchParams)).toEqual({
      showDate: '2026-12-25',
      movieId: SHOWTIME.movie.id,
      cinemaId: SHOWTIME.cinema.id,
      timeFrom: '18:00',
      limit: '100',
    });
  });

  it('keeps only screenings of the matching movies when several match', async () => {
    const dune = (id: string, title: string) => ({ ...MOVIE, id, title });
    const [one, two] = [dune('d1', 'Dune: Part One'), dune('d2', 'Dune: Part Two')];
    const { call } = await setup({
      movies: [one, two, MOVIE],
      showtimes: [SHOWTIME, { ...SHOWTIME, id: 'x', movie: two }],
    });
    const { items } = await call('findShowtimes', { date: '2026-12-25', movie: 'dune' });
    expect(items.map(({ id }) => id)).toEqual(['x']);
  });

  it('finds screenings of one genre in a single call', async () => {
    const { call, urls } = await setup();
    await call('findShowtimes', { date: '2026-12-25', genre: 'Sci-Fi' });
    expect(urls[0]).toBe('/api/v1/catalog/movies?genre=Sci-Fi&limit=100');
    expect(urls).toHaveLength(2);
  });

  it('lists the real cinemas when the place is unknown', async () => {
    const { call, urls } = await setup();
    const result = await call('findShowtimes', { date: '2026-12-25', place: 'Cần Thơ' });
    expect(result.items).toEqual([]);
    expect(result.note).toContain('Cinova Sài Gòn (12 Nguyễn Huệ, Sài Gòn, TP. Hồ Chí Minh)');
    expect(urls.some((url) => url.includes('/showtimes'))).toBe(false);
  });

  it('does not take the street Nguyễn Huệ for the city Huế', async () => {
    const { call } = await setup();
    const { items, note } = await call('findCinemas', { place: 'Huế' });
    expect(items).toHaveLength(1);
    expect(note).toMatch(/^No name matches that place/);
  });

  it('gives start and end in Vietnam time', async () => {
    const { call, seenByModel } = await setup();
    const output = await call('findShowtimes', { date: '2026-12-25' });
    const seen = await seenByModel('findShowtimes', output);
    expect(seen).toContain('"start":"2026-12-25 19:20","end":"2026-12-25 21:48"');
  });

  it('reads prices only for a screening it has shown', async () => {
    const { call, urls } = await setup();
    expect((await call('getPrices', { showtimes: ['s1'] })).note).toMatch(/Unknown refs/);
    expect((await call('getPrices', { showtimes: ['../../admin/users'] })).items).toEqual([]);
    expect(urls).toEqual([]);

    await call('findShowtimes', { date: '2026-12-25' });
    const { items } = await call('getPrices', { showtimes: ['s1', 's9'] });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ ref: 'p1', showtime: { id: SHOWTIME.id } });
  });

  it('says when a day has more screenings than one page', async () => {
    const showtimes = Array.from({ length: 100 }, (_, i) => ({ ...SHOWTIME, id: `show-${i}` }));
    const { call } = await setup({ showtimes });
    const { items, note } = await call('findShowtimes', { date: '2026-12-25' });
    expect(items).toHaveLength(20);
    expect(note).toMatch(/^Only part of a long day was searched/);
  });

  it('asks for each price once and keeps the others when one is gone', async () => {
    const gone = { ...SHOWTIME, id: 'cancelled' };
    const { call, urls } = await setup({ showtimes: [SHOWTIME, gone] });
    await call('findShowtimes', { date: '2026-12-25' });
    urls.length = 0;

    const { items, note } = await call('getPrices', { showtimes: ['s1', 's1', 's2'] });

    expect(urls).toHaveLength(2);
    expect(items.map(({ showtimeId }) => showtimeId)).toEqual([SHOWTIME.id]);
    expect(note).toContain('could not be read');
  });

  it('fails when no price can be read', async () => {
    const { call } = await setup({ showtimes: [{ ...SHOWTIME, id: 'cancelled' }] });
    await call('findShowtimes', { date: '2026-12-25' });
    await expect(call('getPrices', { showtimes: ['s1'] })).rejects.toThrow();
  });

  it.each([
    ['findMovies', { genre: 'Science Fiction' }],
    ['findShowtimes', { date: 'tonight' }],
    ['findShowtimes', { date: '2026-12-25', timeFrom: '25:00' }],
    ['findShowtimes', {}],
  ])('rejects %s with %j', async (name, input) => {
    const { accepts } = await setup();
    expect(accepts(name, input)).toBe(false);
  });
});
