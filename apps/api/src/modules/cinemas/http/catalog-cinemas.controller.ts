import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import { CinemaException } from '../cinemas.errors';
import type { CatalogCinemasService } from '../services/catalog-cinemas.service';
import type { CatalogConcessions } from '../services/cinemas.ports';
import {
  toPublicCinemaConcessionDto,
  type ListPublicCinemaConcessionsQuery,
  type PublicCinemaConcessionPageResponse,
} from './catalog-cinema-concessions.dto';
import {
  toCinemaPublicDetailDto,
  toCinemaPublicDto,
  type CinemaPublicDetailResponse,
  type CinemaPublicPageResponse,
  type ListCatalogCinemasQuery,
} from './catalog-cinemas.dto';
import { cinemaSlugSchema } from './cinemas.dto';

export class CatalogCinemasController {
  constructor(
    private readonly cinemas: CatalogCinemasService,
    private readonly cinemaConcessions: CatalogConcessions,
  ) {}

  async list({
    q,
    province,
    ...query
  }: ListCatalogCinemasQuery): Promise<CinemaPublicPageResponse> {
    const page = await this.cinemas.list({
      ...query,
      q: q || undefined,
      province: province || undefined,
    });
    return PaginatedResponse.of({ ...page, items: page.items.map(toCinemaPublicDto) });
  }

  async getBySlug(slug: string): Promise<CinemaPublicDetailResponse> {
    if (slug !== slug.trim() || !cinemaSlugSchema.safeParse(slug).success) {
      throw new CinemaException('CINEMA.NOT_FOUND', 'Cinema not found');
    }
    const cinema = await this.cinemas.getBySlug(slug);
    return SuccessResponse.of(toCinemaPublicDetailDto(cinema));
  }

  async listConcessions(
    cinemaId: string,
    query: ListPublicCinemaConcessionsQuery,
  ): Promise<PublicCinemaConcessionPageResponse> {
    const page = await this.cinemaConcessions.listPublic(cinemaId, query);
    return PaginatedResponse.of({ ...page, items: page.items.map(toPublicCinemaConcessionDto) });
  }
}
