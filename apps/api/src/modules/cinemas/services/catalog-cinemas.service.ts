import type { Page } from '@repo/contracts';
import { CinemaException } from '../cinemas.errors';
import type {
  CatalogCinema,
  CatalogCinemaDetail,
  ListCatalogCinemasParams,
} from '../model/catalog-cinemas.model';
import type { CatalogCinemasRepository } from '../model/catalog-cinemas.repository';

export type CatalogCinemasReader = Pick<
  CatalogCinemasRepository,
  'list' | 'findBySlug' | 'activeRooms'
>;

/** Public, chain-wide and read-only: never restricted by staff cinema scope. */
export class CatalogCinemasService {
  constructor(private readonly repo: CatalogCinemasReader) {}

  list(query: ListCatalogCinemasParams): Promise<Page<CatalogCinema>> {
    const sort: ListCatalogCinemasParams['sort'] = query.sort.length ? query.sort : ['name:asc'];
    return this.repo.list({ ...query, sort });
  }

  /** Draft, inactive, closed or unknown slugs all return the same 404. */
  async getBySlug(slug: string): Promise<CatalogCinemaDetail> {
    const cinema = await this.repo.findBySlug(slug);
    if (!cinema) throw new CinemaException('CINEMA.NOT_FOUND', 'Cinema not found');
    const rooms = await this.repo.activeRooms(cinema.id);
    return { ...cinema, rooms };
  }
}
