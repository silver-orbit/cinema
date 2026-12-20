import type {
  PublicScreening,
  PublicScreeningReader as PublicScreeningPort,
} from '@/modules/cinemas';
import type { Knex } from 'knex';
import type { CatalogShowtimesRepository } from '../model/catalog-showtimes.repository';
import type { CatalogFilms, CatalogVenues } from './catalog.ports';

/** Reuses the public showtime catalog visibility filter to resolve a screening's locked layout. */
export class PublicScreeningReader implements PublicScreeningPort {
  constructor(
    private readonly repo: CatalogShowtimesRepository,
    private readonly venues: CatalogVenues,
    private readonly films: CatalogFilms,
  ) {}

  findPublicById(
    trx: Knex.Transaction,
    showtimeId: string,
    now: Date,
  ): Promise<PublicScreening | undefined> {
    return this.repo.with(trx).findLayout(showtimeId, now, {
      layoutIds: this.venues.publicLayoutIds(trx),
      versionIds: this.films.publicVersionIds(trx, {}),
    });
  }
}
