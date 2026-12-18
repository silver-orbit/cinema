import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { AuthContext } from '@/common/auth';
import type { AuditContext } from '@/modules/audit-logs';
import type { CinemaConcessionsService } from '../services/cinema-concessions.service';
import {
  toCinemaConcessionDto,
  type CinemaConcessionPageResponse,
  type CinemaConcessionResponse,
  type ListCinemaConcessionsQuery,
  type UpsertCinemaConcessionBody,
} from './cinema-concessions.dto';

function auditContext({ userId }: AuthContext, req: Request): AuditContext {
  return { actorId: userId, ipAddress: req.ip, requestId: req.id ? String(req.id) : undefined };
}

export class CinemaConcessionsController {
  constructor(private readonly cinemaConcessions: CinemaConcessionsService) {}

  async list(
    cinemaId: string,
    query: ListCinemaConcessionsQuery,
    auth: AuthContext,
  ): Promise<CinemaConcessionPageResponse> {
    const page = await this.cinemaConcessions.list(cinemaId, query, auth);
    return PaginatedResponse.of({ ...page, items: page.items.map(toCinemaConcessionDto) });
  }

  async get(
    cinemaId: string,
    concessionId: string,
    auth: AuthContext,
  ): Promise<CinemaConcessionResponse> {
    return SuccessResponse.of(
      toCinemaConcessionDto(await this.cinemaConcessions.get(cinemaId, concessionId, auth)),
    );
  }

  async upsert(
    cinemaId: string,
    concessionId: string,
    body: UpsertCinemaConcessionBody,
    auth: AuthContext,
    req: Request,
  ): Promise<CinemaConcessionResponse> {
    const offering = await this.cinemaConcessions.upsert(
      cinemaId,
      concessionId,
      body,
      auth,
      auditContext(auth, req),
    );
    return SuccessResponse.of(toCinemaConcessionDto(offering));
  }

  async delete(
    cinemaId: string,
    concessionId: string,
    auth: AuthContext,
    req: Request,
  ): Promise<void> {
    await this.cinemaConcessions.delete(cinemaId, concessionId, auth, auditContext(auth, req));
  }
}
