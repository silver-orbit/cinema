import { CatalogClient } from '@/clients/catalog.client';
import { afterEach, describe, expect, it } from 'vitest';
import { SCENES, type SceneName } from '../../evals/fixtures/scenes';
import { startCatalogServer } from '../../evals/fixtures/server';
import { TODAY, TOMORROW } from '../../evals/fixtures/showtimes';

describe('the fixed catalog', () => {
  let close: (() => Promise<unknown>) | undefined;
  afterEach(() => close?.());

  async function open(name: SceneName) {
    const server = await startCatalogServer(SCENES[name]);
    close = server.close;
    return new CatalogClient(server.baseUrl);
  }

  it('refuses a range that runs backwards within the business day, like the real API', async () => {
    const catalog = await open('week');
    const morning = { showDate: TODAY, timeFrom: '00:00', timeTo: '12:00' };
    await expect(catalog.showtimes(morning)).rejects.toMatchObject({ status: 400 });
    await expect(catalog.showtimes({ showDate: TODAY, timeTo: '12:00' })).resolves.toEqual([]);
  });

  it('keeps a show after midnight in the evening before', async () => {
    const catalog = await open('weekAtNight');
    const left = await catalog.showtimes({ showDate: TODAY });
    expect(left.map(({ movie, startAt }) => [movie.title, startAt])).toEqual([
      ['The Conjuring', '2026-12-25T17:45:00.000Z'],
    ]);
  });

  it('has no screening of Inside Out today and two tomorrow', async () => {
    const catalog = await open('week');
    const { id } = SCENES.week.movies.find(({ title }) => title === 'Inside Out')!;
    expect(await catalog.showtimes({ showDate: TODAY, movieId: id })).toEqual([]);
    expect(await catalog.showtimes({ showDate: TOMORROW, movieId: id })).toHaveLength(2);
  });

  it('gives one page in order when no day is asked', async () => {
    const all = await (await open('week')).showtimes({});
    expect(all).toHaveLength(100);
    expect(all.map(({ startAt }) => startAt)).toEqual(all.map(({ startAt }) => startAt).sort());
  });

  it('has no price for an unknown screening', async () => {
    const catalog = await open('week');
    await expect(catalog.prices('missing')).rejects.toMatchObject({ status: 404 });
  });
});
