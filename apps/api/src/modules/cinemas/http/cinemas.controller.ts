import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { AuthContext } from '@/common/auth';
import type { AuditContext } from '@/modules/audit-logs';
import type { CinemasService } from '../services/cinemas.service';
import {
  toCinemaAdminDto,
  type CinemaAdminPageResponse,
  type CinemaAdminResponse,
  type CreateCinemaBody,
  type ListCinemasQuery,
  type UpdateCinemaBody,
} from './cinemas.dto';

function auditContext({ userId }: AuthContext, req: Request): AuditContext {
  return { actorId: userId, ipAddress: req.ip, requestId: req.id ? String(req.id) : undefined };
}

export class CinemasController {
  constructor(private readonly cinemas: CinemasService) {}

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
}
