import type { AuthContext } from '@/common/auth';
import { operator } from '@/modules/audit-logs';
import { SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { SeatsService } from '../services/seats.service';
import { toSeatDto, type SeatResponse, type UpdateSeatStatusBody } from './seats.dto';

export class AdminSeatsController {
  constructor(private readonly seats: SeatsService) {}

  async updateStatus(
    id: string,
    body: UpdateSeatStatusBody,
    auth: AuthContext,
    req: Request,
  ): Promise<SeatResponse> {
    const seat = await this.seats.updateStatus(id, { status: body.status }, operator(auth, req));
    return SuccessResponse.of(toSeatDto(seat));
  }
}
