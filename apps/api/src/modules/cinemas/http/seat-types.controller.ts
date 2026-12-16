import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { AuthContext } from '@/common/auth';
import type { AuditContext } from '@/modules/audit-logs';
import type { SeatTypesService } from '../services/seat-types.service';
import {
  toSeatTypeDto,
  type CreateSeatTypeBody,
  type ListSeatTypesQuery,
  type SeatTypePageResponse,
  type SeatTypeResponse,
  type UpdateSeatTypeBody,
} from './seat-types.dto';

function auditContext({ userId }: AuthContext, req: Request): AuditContext {
  return { actorId: userId, ipAddress: req.ip, requestId: req.id ? String(req.id) : undefined };
}

export class SeatTypesController {
  constructor(private readonly seatTypes: SeatTypesService) {}

  async list(query: ListSeatTypesQuery): Promise<SeatTypePageResponse> {
    const page = await this.seatTypes.list(query);
    return PaginatedResponse.of({ ...page, items: page.items.map(toSeatTypeDto) });
  }

  async create(
    body: CreateSeatTypeBody,
    auth: AuthContext,
    req: Request,
  ): Promise<SeatTypeResponse> {
    return SuccessResponse.of(
      toSeatTypeDto(await this.seatTypes.create(body, auditContext(auth, req))),
    );
  }

  async update(
    code: string,
    body: UpdateSeatTypeBody,
    auth: AuthContext,
    req: Request,
  ): Promise<SeatTypeResponse> {
    const updated = await this.seatTypes.update(code, body, auditContext(auth, req));
    return SuccessResponse.of(toSeatTypeDto(updated));
  }

  async delete(code: string, auth: AuthContext, req: Request): Promise<void> {
    await this.seatTypes.delete(code, auditContext(auth, req));
  }
}
