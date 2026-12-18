import { PaginatedResponse } from '@repo/contracts';
import type { CinemaConcessionsService } from '../services/cinema-concessions.service';
import {
  toPublicCinemaConcessionDto,
  type ListPublicCinemaConcessionsQuery,
  type PublicCinemaConcessionPageResponse,
} from './catalog-cinema-concessions.dto';

export class CatalogCinemaConcessionsController {
  constructor(private readonly cinemaConcessions: CinemaConcessionsService) {}

  async list(
    cinemaId: string,
    query: ListPublicCinemaConcessionsQuery,
  ): Promise<PublicCinemaConcessionPageResponse> {
    const page = await this.cinemaConcessions.listPublic(cinemaId, query);
    return PaginatedResponse.of({ ...page, items: page.items.map(toPublicCinemaConcessionDto) });
  }
}
