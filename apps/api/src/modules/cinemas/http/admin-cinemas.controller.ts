import type { AuthContext } from '@/common/auth';
import { auditContext, operator } from '@/modules/audit-logs';
import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { CinemasService } from '../services/cinemas.service';
import type { RoomsService } from '../services/rooms.service';
import {
  toCinemaAdminDto,
  type CinemaAdminPageResponse,
  type CinemaAdminResponse,
  type CreateCinemaBody,
  type ListCinemasQuery,
  type UpdateCinemaBody,
} from './cinemas.dto';
import {
  toRoomDto,
  type CreateRoomBody,
  type ListRoomsQuery,
  type RoomPageResponse,
  type RoomResponse,
} from './rooms.dto';

export class AdminCinemasController {
  constructor(
    private readonly cinemas: CinemasService,
    private readonly rooms: RoomsService,
  ) {}

  async list(query: ListCinemasQuery, auth: AuthContext): Promise<CinemaAdminPageResponse> {
    const page = await this.cinemas.list(query, auth);
    return PaginatedResponse.of({ ...page, items: page.items.map(toCinemaAdminDto) });
  }

  async get(id: string, auth: AuthContext): Promise<CinemaAdminResponse> {
    return SuccessResponse.of(toCinemaAdminDto(await this.cinemas.get(id, auth)));
  }

  async create(
    body: CreateCinemaBody,
    auth: AuthContext,
    req: Request,
  ): Promise<CinemaAdminResponse> {
    return SuccessResponse.of(
      toCinemaAdminDto(await this.cinemas.create(body, auditContext(auth, req))),
    );
  }

  async update(
    id: string,
    body: UpdateCinemaBody,
    auth: AuthContext,
    req: Request,
  ): Promise<CinemaAdminResponse> {
    const cinema = await this.cinemas.update(id, body, auditContext(auth, req));
    return SuccessResponse.of(toCinemaAdminDto(cinema));
  }

  async delete(id: string, auth: AuthContext, req: Request): Promise<void> {
    await this.cinemas.delete(id, auditContext(auth, req));
  }

  async listRooms(
    cinemaId: string,
    query: ListRoomsQuery,
    auth: AuthContext,
  ): Promise<RoomPageResponse> {
    const page = await this.rooms.list(cinemaId, query, auth);
    return PaginatedResponse.of({ ...page, items: page.items.map(toRoomDto) });
  }

  async createRoom(
    cinemaId: string,
    body: CreateRoomBody,
    auth: AuthContext,
    req: Request,
  ): Promise<RoomResponse> {
    return SuccessResponse.of(
      toRoomDto(await this.rooms.create(cinemaId, body, operator(auth, req))),
    );
  }
}
