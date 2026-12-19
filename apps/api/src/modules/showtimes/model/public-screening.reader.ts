import type { Knex } from 'knex';
import type {
  PublicScreening,
  PublicScreeningReader as PublicScreeningPort,
} from '@/modules/cinemas';
import type { CatalogFilms, CatalogVenues } from '../services/catalog-ports';
import { CatalogShowtimesRepository } from './catalog-showtimes.repository';

/** Reuses the public showtime catalog visibility filter to resolve a screening's locked layout. */
export class PublicScreeningReader implements PublicScreeningPort {
  private readonly repo = new CatalogShowtimesRepository();

  constructor(
    private readonly venues: CatalogVenues,
    private readonly films: CatalogFilms,
  ) {}

  findPublicById(
    trx: Knex.Transaction,
    showtimeId: string,
    now: Date,
  ): Promise<PublicScreening | undefined> {
    return this.repo.findLayout(trx, showtimeId, now, {
      layoutIds: this.venues.publicLayoutIds(trx),
      versionIds: this.films.publicVersionIds(trx, {}),
    });
  }
}
