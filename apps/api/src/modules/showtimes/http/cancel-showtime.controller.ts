import { SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { AuthContext } from '@/common/auth';
import type { ShowtimeCancellationService } from '../services/showtime-cancellation.service';
import type { CancelShowtimeBody } from './cancel-showtime.dto';
import { toShowtimeAdminDto } from './showtimes.dto';

export class CancelShowtimeController {
  constructor(private readonly cancellation: ShowtimeCancellationService) {}

  async cancel(id: string, { reason, note }: CancelShowtimeBody, auth: AuthContext, req: Request) {
    const show = await this.cancellation.cancel(
      id,
      { reason, note: note || null },
      {
        auth,
        actor: {
          actorId: auth.userId,
          ipAddress: req.ip,
          requestId: req.id ? String(req.id) : undefined,
        },
      },
    );
    return SuccessResponse.of(toShowtimeAdminDto(show));
  }
}
