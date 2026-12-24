import type { AuthContext } from '@/common/auth';
import { operator } from '@/modules/audit-logs';
import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { ShowtimeCancellationService } from '../services/showtime-cancellation.service';
import type { ShowtimePricingService } from '../services/showtime-pricing.service';
import type { ShowtimesService } from '../services/showtimes.service';
import {
  toPreviewPricesDto,
  toShowtimeAdminDto,
  toShowtimeScheduleDto,
  type CancelShowtimeBody,
  type CreateShowtimeBody,
  type ListShowtimesQuery,
  type PreviewPricesResponse,
  type ShowtimeResponse,
  type ShowtimeSchedulePageResponse,
  type ShowtimeScheduleResponse,
  type UpdateShowtimeBody,
} from './showtimes.dto';

function toDraft(body: CreateShowtimeBody) {
  return {
    ...body,
    startAt: new Date(body.startAt),
    salesOpenAt: body.salesOpenAt ? new Date(body.salesOpenAt) : null,
  };
}
function bulkResponse(shows: { id: string }[]) {
  return SuccessResponse.of({ ids: shows.map((s) => s.id) });
}
export class AdminShowtimesController {
  constructor(
    private readonly service: ShowtimesService,
    private readonly cancellation: ShowtimeCancellationService,
    private readonly pricing: ShowtimePricingService,
  ) {}

  async createMany(items: CreateShowtimeBody[], auth: AuthContext, req: Request) {
    return bulkResponse(await this.service.createMany(items.map(toDraft), operator(auth, req)));
  }
  async publishMany(ids: string[], auth: AuthContext, req: Request) {
    return bulkResponse(await this.service.publishMany(ids, operator(auth, req)));
  }
  async deleteMany(ids: string[], auth: AuthContext, req: Request) {
    return bulkResponse(await this.service.deleteDrafts(ids, operator(auth, req)));
  }
  async cancelMany(
    { ids, reason, note }: CancelShowtimeBody & { ids: string[] },
    auth: AuthContext,
    req: Request,
  ) {
    return bulkResponse(
      await this.cancellation.cancelMany(ids, { reason, note: note || null }, operator(auth, req)),
    );
  }
  async previewPrices(showtimeId: string, auth: AuthContext): Promise<PreviewPricesResponse> {
    return SuccessResponse.of(
      toPreviewPricesDto(showtimeId, await this.pricing.previewPrices(showtimeId, auth)),
    );
  }

  async create(
    body: CreateShowtimeBody,
    auth: AuthContext,
    req: Request,
  ): Promise<ShowtimeResponse> {
    const { show, now } = await this.service.create(toDraft(body), operator(auth, req));
    return SuccessResponse.of(toShowtimeAdminDto(show, now));
  }

  async publish(id: string, auth: AuthContext, req: Request): Promise<ShowtimeResponse> {
    const { show, now } = await this.service.publish(id, operator(auth, req));
    return SuccessResponse.of(toShowtimeAdminDto(show, now));
  }

  async changeSalesWindow(
    id: string,
    open: string | null,
    auth: AuthContext,
    req: Request,
  ): Promise<ShowtimeResponse> {
    const { show, now } = await this.service.changeSalesWindow(
      id,
      open ? new Date(open) : null,
      operator(auth, req),
    );
    return SuccessResponse.of(toShowtimeAdminDto(show, now));
  }

  async list(query: ListShowtimesQuery, auth: AuthContext): Promise<ShowtimeSchedulePageResponse> {
    const { page, now } = await this.service.list(query, auth);
    return PaginatedResponse.of({
      ...page,
      items: page.items.map((item) => toShowtimeScheduleDto(item, now)),
    });
  }

  async get(id: string, auth: AuthContext): Promise<ShowtimeScheduleResponse> {
    const { item, now } = await this.service.get(id, auth);
    return SuccessResponse.of(toShowtimeScheduleDto(item, now));
  }

  async update(
    id: string,
    body: UpdateShowtimeBody,
    auth: AuthContext,
    req: Request,
  ): Promise<ShowtimeResponse> {
    const { startAt, salesOpenAt, ...rest } = body;
    const { show, now } = await this.service.updateDraft(
      id,
      {
        ...rest,
        ...(startAt === undefined ? {} : { startAt: new Date(startAt) }),
        ...(salesOpenAt === undefined
          ? {}
          : { salesOpenAt: salesOpenAt === null ? null : new Date(salesOpenAt) }),
      },
      operator(auth, req),
    );
    return SuccessResponse.of(toShowtimeAdminDto(show, now));
  }

  async delete(id: string, auth: AuthContext, req: Request): Promise<void> {
    await this.service.deleteDraft(id, operator(auth, req));
  }

  async cancel(
    id: string,
    { reason, note }: CancelShowtimeBody,
    auth: AuthContext,
    req: Request,
  ): Promise<ShowtimeResponse> {
    const { show, now } = await this.cancellation.cancel(
      id,
      { reason, note: note || null },
      operator(auth, req),
    );
    return SuccessResponse.of(toShowtimeAdminDto(show, now));
  }
}
