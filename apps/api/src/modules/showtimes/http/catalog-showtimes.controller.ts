import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { CatalogShowtimesService } from '../services/catalog-showtimes.service';
import type { CatalogSeatInventory } from '../services/catalog.ports';
import { businessMinute } from '../services/schedule.policy';
import type { ShowtimePricingService } from '../services/showtime-pricing.service';
import {
  toScreeningSeatInventoryDto,
  type ScreeningSeatInventoryResponse,
} from './catalog-seats.dto';
import {
  toShowtimePublicDto,
  type CatalogShowtimePageResponse,
  type CatalogShowtimeResponse,
  type ListCatalogShowtimesQuery,
} from './catalog-showtimes.dto';
import { toPublicPricesDto, type PublicPricesResponse } from './showtimes.dto';

export class CatalogShowtimesController {
  constructor(
    private readonly showtimes: CatalogShowtimesService,
    private readonly pricing: ShowtimePricingService,
    private readonly seats: CatalogSeatInventory,
  ) {}

  async list({
    timeFrom,
    timeTo,
    ...query
  }: ListCatalogShowtimesQuery): Promise<CatalogShowtimePageResponse> {
    const { now, ...page } = await this.showtimes.list({
      ...query,
      fromMinute: timeFrom === undefined ? undefined : businessMinute(timeFrom),
      toMinute: timeTo === undefined ? undefined : businessMinute(timeTo, true),
    });
    const result = PaginatedResponse.of({
      ...page,
      items: page.items.map((show) => toShowtimePublicDto(show, now)),
    });
    return { ...result, timestamp: now.toISOString() };
  }

  async get(id: string): Promise<CatalogShowtimeResponse> {
    const { item, now } = await this.showtimes.get(id);
    return { ...SuccessResponse.of(toShowtimePublicDto(item, now)), timestamp: now.toISOString() };
  }

  async publicPrices(showtimeId: string): Promise<PublicPricesResponse> {
    return SuccessResponse.of(
      toPublicPricesDto(showtimeId, await this.pricing.getPublicPrices(showtimeId)),
    );
  }

  async getScreeningInventory(showtimeId: string): Promise<ScreeningSeatInventoryResponse> {
    const inventory = await this.seats.getScreeningInventory(showtimeId);
    return SuccessResponse.of(toScreeningSeatInventoryDto(inventory));
  }
}
