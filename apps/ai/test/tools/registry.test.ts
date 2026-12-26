import { chatShowtimeSchema } from '@repo/contracts';
import type { ToolSet } from 'ai';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { CatalogClient } from '@/clients/catalog.client';
import { CardDeck } from '@/memory';
import { createToolRegistry } from '@/tools';
import { MOVIE, SHOWTIME, startCatalog, type CatalogData } from '../support/catalog';

const NOW = new Date('2026-12-25T08:00:00.000Z');

type Result = { items: Record<string, unknown>[]; note?: string };

describe('tool registry', () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(() => close?.());

  async function setup(data?: CatalogData, now = NOW) {
    const { baseUrl, urls, close: stop } = await startCatalog(data);
    close = stop;
    const tools: ToolSet = createToolRegistry({
      catalog: new CatalogClient(baseUrl),
      deck: new CardDeck(),
      now,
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

  it.each([
    ['findMovies', { title: 'Người Nhện' }],
    ['findShowtimes', { date: '2026-12-25', title: 'Người Nhện' }],
  ])('%s offers the real titles when a translated name matches none', async (name, input) => {
    const movies = [MOVIE, { ...MOVIE, id: 'spider', title: 'Spider-Man: No Way Home' }];
    const { call } = await setup({ movies });
    const { items, note } = await call(name, input);
    expect(items).toEqual([]);
    expect(note).toContain('CVA has: Inception, Spider-Man: No Way Home.');
  });

  it.each([
    ['findMovies', {}],
    ['findShowtimes', { date: '2026-12-25' }],
  ])('%s falls back to the English title', async (name, input) => {
    const { call } = await setup();
    const names = { title: 'Kẻ đánh cắp giấc mơ', englishTitle: 'Inception' };
    expect((await call(name, { ...input, ...names })).items).toHaveLength(1);
  });

  it('gives the model a short version without ids or images', async () => {
    const { call, seenByModel } = await setup();
    const seen = await seenByModel('findMovies', await call('findMovies', {}));
    expect(seen).toContain('"ref":"m1"');
    expect(seen).not.toContain(MOVIE.id);
    expect(seen).not.toContain('tmdb');
    expect(seen.length).toBeLessThan(450);
  });

  it('gives the totals, so the model never counts', async () => {
    const movies = Array.from({ length: 15 }, (_, i) => ({
      ...MOVIE,
      id: `movie-${i}`,
      status: i < 11 ? 'now_showing' : 'coming_soon',
    }));
    const { call } = await setup({ movies });
    const { items, note } = await call('findMovies', {});
    expect(items).toHaveLength(15);
    expect(note).toBe('Total movies: 15 (now showing 11, coming soon 4).');
  });

  it('puts movies that are showing now before the ones to come', async () => {
    const movies = [{ ...MOVIE, id: 'later', status: 'coming_soon' }, MOVIE];
    const { call } = await setup({ movies });
    const { items } = await call('findMovies', {});
    expect(items.map(({ id }) => id)).toEqual([MOVIE.id, 'later']);
  });

  it('gives a whole day with one ref for the list, and says when it had to cut', async () => {
    const hanoi = { ...SHOWTIME.cinema, id: 'hanoi', name: 'Cinova Hà Nội' };
    const showtimes = Array.from({ length: 60 }, (_, i) => ({
      ...SHOWTIME,
      id: `show-${i}`,
      cinema: i < 25 ? SHOWTIME.cinema : hanoi,
    }));
    const day = { date: '2026-12-25' };
    const { call, seenByModel } = await setup({ showtimes: showtimes.slice(0, 40) });
    const whole = await call('findShowtimes', day);
    expect(whole.items).toHaveLength(40);
    expect(whole.note).toBe(
      'Total screenings that can still be booked: 40 (Cinova Sài Gòn 25, Cinova Hà Nội 15).',
    );
    expect(await seenByModel('findShowtimes', whole)).toContain('"list":"l1"');
    await close?.();

    const cut = await (await setup({ showtimes })).call('findShowtimes', day);
    expect(cut.items).toHaveLength(50);
    expect(cut.note).toMatch(
      /^Total screenings that can still be booked: 60 .* Only the first 50 are listed/,
    );
  });

  it.each([
    ['today', '2026-12-27'],
    ['tomorrow', '2026-12-28'],
    ['2026-12-30', '2026-12-30'],
  ])('reads %s by the clock of Vietnam, also before 07:00', async (date, showDate) => {
    const { call, urls } = await setup({}, new Date('2026-12-26T18:00:00.000Z'));
    await call('findShowtimes', { date });
    await call('findMovies', { date });
    expect(urls.filter((url) => url.includes(`showDate=${showDate}`))).toHaveLength(2);
  });

  it.each([
    ['until the last order can be made', '2026-12-25T12:24:59.000Z', 1],
    ['no longer from that moment on', '2026-12-25T12:25:00.000Z', 0],
  ])('finds a screening %s', async (_case, now, count) => {
    const { call } = await setup({}, new Date(now));
    expect((await call('findShowtimes', { date: '2026-12-25' })).items).toHaveLength(count);
    expect((await call('findMovies', { date: '2026-12-25' })).items).toHaveLength(count);
  });

  it('counts only screenings that can still be booked', async () => {
    const closed = { ...SHOWTIME, id: 'closed', orderCreationDeadline: NOW.toISOString() };
    const { call } = await setup({ showtimes: [closed, SHOWTIME] });
    const { items, note } = await call('findShowtimes', { date: '2026-12-25' });
    expect(items.map(({ id }) => id)).toEqual([SHOWTIME.id]);
    expect(note).toBe('Total screenings that can still be booked: 1 (Cinova Sài Gòn 1).');
  });

  it('finds only the movies that are on that day', async () => {
    const { call, urls } = await setup({ movies: [{ ...MOVIE, id: 'other' }, MOVIE] });
    const { items, note } = await call('findMovies', { date: '2026-12-25' });
    expect(items.map(({ id }) => id)).toEqual([MOVIE.id]);
    expect(note).toMatch(/^Total movies: 1 /);
    expect(urls).toContain('/api/v1/catalog/showtimes?showDate=2026-12-25&limit=100');
  });

  it('says when the movies come from only part of a long day', async () => {
    const showtimes = Array.from({ length: 100 }, (_, i) => ({ ...SHOWTIME, id: `show-${i}` }));
    const { call } = await setup({ showtimes });
    const { note } = await call('findMovies', { date: '2026-12-25' });
    expect(note).toMatch(/^Only part of a long day was searched/);
  });

  it.each([
    ['2026-12-25T10:00:00.000Z', '"onSaleFrom":"2026-12-25 17:00"'],
    [null, '"onSaleFrom":"not announced"'],
  ])('tells the model that sales open at %s', async (salesOpenAt, expected) => {
    const { call, seenByModel } = await setup({ showtimes: [{ ...SHOWTIME, salesOpenAt }] });
    const output = await call('findShowtimes', { date: '2026-12-25' });
    expect(await seenByModel('findShowtimes', output)).toContain(expected);
  });

  it('turns names into ids for the showtime query', async () => {
    const { call, urls } = await setup();
    const input = { date: '2026-12-25', title: 'inception', place: 'sai gon', timeFrom: '18:00' };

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
    const { items } = await call('findShowtimes', { date: '2026-12-25', title: 'dune' });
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

  it('says when only part of a long day could be read', async () => {
    const showtimes = Array.from({ length: 100 }, (_, i) => ({ ...SHOWTIME, id: `show-${i}` }));
    const { call } = await setup({ showtimes });
    const { items, note } = await call('findShowtimes', { date: '2026-12-25' });
    expect(items).toHaveLength(50);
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
    ['findMovies', { date: 'weekend' }],
    ['findShowtimes', { date: '2026-12-25', timeFrom: '25:00' }],
    ['findShowtimes', {}],
  ])('rejects %s with %j', async (name, input) => {
    const { accepts } = await setup();
    expect(accepts(name, input)).toBe(false);
  });
});
