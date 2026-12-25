import { ServiceUnavailableException } from '@repo/backend';
import { afterEach, describe, expect, it } from 'vitest';
import { CatalogClient } from '@/clients/catalog.client';
import { MOVIE, SHOWTIME, startCatalog, type CatalogData } from '../support/catalog';

describe('CatalogClient', () => {
  let close: (() => Promise<void>) | undefined;
  afterEach(() => close?.());

  async function connect(data?: CatalogData, status?: number) {
    const catalog = await startCatalog(data, status);
    close = catalog.close;
    return { catalog: new CatalogClient(catalog.baseUrl), urls: catalog.urls };
  }

  it('keeps only the fields the assistant needs', async () => {
    const { catalog } = await connect({ movies: [{ ...MOVIE, internalNote: 'hidden' }] });
    expect(await catalog.movies()).toEqual([MOVIE]);
  });

  it('leaves out missing filters', async () => {
    const { catalog, urls } = await connect();
    await catalog.showtimes({ showDate: '2026-12-25', timeFrom: '18:00' });
    expect(urls).toEqual([
      '/api/v1/catalog/showtimes?showDate=2026-12-25&timeFrom=18:00&limit=100',
    ]);
  });

  it('reads the prices of one screening', async () => {
    const { catalog, urls } = await connect();
    expect((await catalog.prices(SHOWTIME.id)).prices).toHaveLength(1);
    expect(urls).toEqual([`/api/v1/catalog/showtimes/${SHOWTIME.id}/prices`]);
  });

  it('fails when the core API fails', async () => {
    const { catalog } = await connect({}, 500);
    await expect(catalog.movies()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
