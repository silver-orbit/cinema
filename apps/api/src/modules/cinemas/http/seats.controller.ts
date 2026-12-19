import { SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { AuthContext } from '@/common/auth';
import type { SeatsService } from '../services/seats.service';
import {
  toScreeningSeatInventoryDto,
  toSeatDto,
  type ScreeningSeatInventoryResponse,
  type SeatResponse,
  type UpdateSeatStatusBody,
} from './seats.dto';

function actor(auth: AuthContext, req: Request) {
  return {
    actorId: auth.userId,
    ipAddress: req.ip,
    requestId: req.id ? String(req.id) : undefined,
  };
}

export class SeatsController {
  constructor(private readonly service: SeatsService) {}

  async getScreeningInventory(showtimeId: string): Promise<ScreeningSeatInventoryResponse> {
    const inventory = await this.service.getScreeningInventory(showtimeId);
    return SuccessResponse.of(toScreeningSeatInventoryDto(inventory));
  }

  async updateStatus(
    id: string,
    body: UpdateSeatStatusBody,
    auth: AuthContext,
    req: Request,
  ): Promise<SeatResponse> {
    const seat = await this.service.updateStatus(
      id,
      { status: body.status },
      auth,
      actor(auth, req),
    );
    return SuccessResponse.of(toSeatDto(seat));
  }
}
