import { PaginatedResponse } from '@repo/contracts';
import type { CinemaCombosService } from '../services/cinema-combos.service';
import {
  toPublicCinemaComboDto,
  type ListPublicCinemaCombosQuery,
  type PublicCinemaComboPageResponse,
} from './catalog-cinema-combos.dto';

export class CatalogCinemaCombosController {
  constructor(private readonly cinemaCombos: CinemaCombosService) {}

  async list(
    cinemaId: string,
    query: ListPublicCinemaCombosQuery,
  ): Promise<PublicCinemaComboPageResponse> {
    const page = await this.cinemaCombos.listPublic(cinemaId, query);
    return PaginatedResponse.of({ ...page, items: page.items.map(toPublicCinemaComboDto) });
  }
}
