import { databaseNow, type DatabaseClock } from '@/db/clock';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import {
  type CatalogShowtimesRepository,
  type PublicShowtime,
  type PublicShowtimeFilters,
} from '../model/catalog-showtimes.repository';
import { ShowtimeException } from '../showtimes.errors';
import type {
  CatalogFilm,
  CatalogFilms,
  CatalogFormat,
  CatalogVenue,
  CatalogVenues,
} from './catalog.ports';
import { readShowtimeLabels, requiredLabel } from './showtime-labels';

export type CatalogDependencies = { venues: CatalogVenues; films: CatalogFilms };
export type CatalogShowtime = PublicShowtime & CatalogVenue & CatalogFilm;
export type CatalogQuery = PublicShowtimeFilters & CatalogFormat & { page: number; limit: number };

/**
 * Guests see a screening from publication until sales close, as with public prices. Each request
 * reads one snapshot with one clock; `now` is injectable so tests can stand on the boundaries.
 */
export class CatalogShowtimesService {
  constructor(
    private readonly repo: CatalogShowtimesRepository,
    private readonly db: Db,
    private readonly deps: CatalogDependencies,
    private readonly clock: DatabaseClock = databaseNow,
  ) {}

  list(query: CatalogQuery) {
    return this.read(async (trx) => {
      const now = await this.clock(trx);
      const { dimension, experience, ...filters } = query;
      const page = await this.repo
        .with(trx)
        .list(filters, now, this.visible(trx, { dimension, experience }));
      return { ...page, items: await this.withCatalog(trx, page.items), now };
    });
  }

  get(id: string) {
    return this.read(async (trx) => {
      const now = await this.clock(trx);
      const show = await this.repo.with(trx).find(id, now, this.visible(trx, {}));
      if (!show) throw new ShowtimeException('SHOWTIME.NOT_FOUND', 'Screening not found');
      const [item] = await this.withCatalog(trx, [show]);
      return { item: item!, now };
    });
  }

  private visible(trx: Knex.Transaction, format: CatalogFormat) {
    return {
      layoutIds: this.deps.venues.publicLayoutIds(trx),
      versionIds: this.deps.films.publicVersionIds(trx, format),
    };
  }

  /** One query per port for the whole page. */
  private async withCatalog(trx: Knex.Transaction, shows: PublicShowtime[]) {
    const { venues, films } = await readShowtimeLabels(trx, shows, this.deps);
    return shows.map((show): CatalogShowtime => {
      const venue = requiredLabel(venues, show.roomId, 'room', show.id);
      const film = requiredLabel(films, show.movieVersionId, 'version', show.id);
      return { ...show, ...venue, ...film };
    });
  }

  private read<T>(work: (trx: Knex.Transaction) => Promise<T>) {
    return this.db.transaction(work, { isolationLevel: 'repeatable read', readOnly: true });
  }
}
