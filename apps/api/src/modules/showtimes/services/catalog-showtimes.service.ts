import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import {
  CatalogShowtimesRepository,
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
} from './catalog-ports';

export type CatalogDependencies = { venues: CatalogVenues; films: CatalogFilms };
export type CatalogShowtime = PublicShowtime & CatalogVenue & CatalogFilm;
export type CatalogQuery = PublicShowtimeFilters & CatalogFormat & { page: number; limit: number };

/**
 * Guests see a screening from publication until sales close, as with public prices. Each request
 * reads one snapshot with one clock; `now` is injectable so tests can stand on the boundaries.
 */
export class CatalogShowtimesService {
  private readonly repo = new CatalogShowtimesRepository();

  constructor(
    private readonly db: Db,
    private readonly deps: CatalogDependencies,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  list(query: CatalogQuery) {
    const now = this.clock();
    return this.read(async (trx) => {
      const { dimension, experience, ...filters } = query;
      const page = await this.repo.list(
        trx,
        filters,
        now,
        this.visible(trx, { dimension, experience }),
      );
      return { ...page, items: await this.withCatalog(trx, page.items), now };
    });
  }

  get(id: string) {
    const now = this.clock();
    return this.read(async (trx) => {
      const show = await this.repo.find(trx, id, now, this.visible(trx, {}));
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
    const [venues, films] = await Promise.all([
      this.deps.venues.venues(trx, [...new Set(shows.map((s) => s.roomId))]),
      this.deps.films.films(trx, [...new Set(shows.map((s) => s.movieVersionId))]),
    ]);
    return shows.map((show): CatalogShowtime => {
      const venue = venues.get(show.roomId);
      const film = films.get(show.movieVersionId);
      // The snapshot that passed the visibility filter also holds these rows.
      if (!venue || !film) throw new Error(`Catalog rows missing for screening ${show.id}`);
      return { ...show, ...venue, ...film };
    });
  }

  private read<T>(work: (trx: Knex.Transaction) => Promise<T>) {
    return this.db.transaction(work, { isolationLevel: 'repeatable read', readOnly: true });
  }
}
