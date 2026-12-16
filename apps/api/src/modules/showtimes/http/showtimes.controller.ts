import { SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { AuthContext } from '@/common/auth';
import type { ShowtimesService } from '../services/showtimes.service';
import { toShowtimeAdminDto, type CreateShowtimeBody } from './showtimes.dto';

function operator(auth: AuthContext, req: Request) {
  return {
    auth,
    actor: {
      actorId: auth.userId,
      ipAddress: req.ip,
      requestId: req.id ? String(req.id) : undefined,
    },
  };
}
export class ShowtimesController {
  constructor(private readonly service: ShowtimesService) {}
  async publicPrices(showtimeId: string) {
    const rows = await this.service.prices(showtimeId);
    const prices = rows.map(({ seatTypeCode, amount, maxOccupancy }) => ({
      seatTypeCode,
      amount,
      maxOccupancy,
    }));
    return SuccessResponse.of({ showtimeId, currency: 'VND' as const, prices });
  }

  async previewPrices(showtimeId: string, auth: AuthContext) {
    const prices = await this.service.prices(showtimeId, auth);
    return SuccessResponse.of({ showtimeId, currency: 'VND' as const, prices });
  }

  async create(body: CreateShowtimeBody, auth: AuthContext, req: Request) {
    const show = await this.service.create(
      {
        ...body,
        startAt: new Date(body.startAt),
        salesOpenAt: body.salesOpenAt ? new Date(body.salesOpenAt) : null,
      },
      operator(auth, req),
    );
    return SuccessResponse.of(toShowtimeAdminDto(show));
  }
  async publish(id: string, auth: AuthContext, req: Request) {
    return SuccessResponse.of(
      toShowtimeAdminDto(await this.service.publish(id, operator(auth, req))),
    );
  }
  async changeSalesWindow(id: string, open: string | null, auth: AuthContext, req: Request) {
    const show = await this.service.changeSalesWindow(
      id,
      open ? new Date(open) : null,
      operator(auth, req),
    );
    return SuccessResponse.of(toShowtimeAdminDto(show));
  }
}
