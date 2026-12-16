import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { CatalogShowtimesService } from '../services/catalog-showtimes.service';
import { businessMinute } from '../services/catalog.policy';
import { toShowtimePublicDto, type ListCatalogShowtimesQuery } from './catalog-showtimes.dto';

export class CatalogShowtimesController {
  constructor(private readonly showtimes: CatalogShowtimesService) {}

  async list({ timeFrom, timeTo, ...query }: ListCatalogShowtimesQuery) {
    const { now, ...page } = await this.showtimes.list({
      ...query,
      fromMinute: timeFrom === undefined ? undefined : businessMinute(timeFrom),
      toMinute: timeTo === undefined ? undefined : businessMinute(timeTo, true),
    });
    return PaginatedResponse.of({
      ...page,
      items: page.items.map((show) => toShowtimePublicDto(show, now)),
    });
  }

  async get(id: string) {
    const { item, now } = await this.showtimes.get(id);
    return SuccessResponse.of(toShowtimePublicDto(item, now));
  }
}
