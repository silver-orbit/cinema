import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { AuthContext } from '@/common/auth';
import type { AuditContext } from '@/modules/audit-logs';
import type { RoomsService } from '../services/rooms.service';
import {
  toRoomDto,
  type CreateRoomBody,
  type ListRoomsQuery,
  type RoomPageResponse,
  type RoomResponse,
  type UpdateRoomBody,
} from './rooms.dto';

function auditContext({ userId }: AuthContext, req: Request): AuditContext {
  return { actorId: userId, ipAddress: req.ip, requestId: req.id ? String(req.id) : undefined };
}

export class RoomsController {
  constructor(private readonly rooms: RoomsService) {}

  async list(
    cinemaId: string,
    query: ListRoomsQuery,
    auth: AuthContext,
  ): Promise<RoomPageResponse> {
    const page = await this.rooms.list(cinemaId, query, auth);
    return PaginatedResponse.of({ ...page, items: page.items.map(toRoomDto) });
  }

  async get(id: string, auth: AuthContext): Promise<RoomResponse> {
    return SuccessResponse.of(toRoomDto(await this.rooms.get(id, auth)));
  }

  async create(
    cinemaId: string,
    body: CreateRoomBody,
    auth: AuthContext,
    req: Request,
  ): Promise<RoomResponse> {
    return SuccessResponse.of(
      toRoomDto(await this.rooms.create(cinemaId, body, auth, auditContext(auth, req))),
    );
  }

  async update(
    id: string,
    body: UpdateRoomBody,
    auth: AuthContext,
    req: Request,
  ): Promise<RoomResponse> {
    return SuccessResponse.of(
      toRoomDto(await this.rooms.update(id, body, auth, auditContext(auth, req))),
    );
  }

  async delete(id: string, auth: AuthContext, req: Request): Promise<void> {
    await this.rooms.delete(id, auth, auditContext(auth, req));
  }
}
