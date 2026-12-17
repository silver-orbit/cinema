import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { AuthContext } from '@/common/auth';
import type { AuditContext } from '@/modules/audit-logs';
import type { CinemaCombosService } from '../services/cinema-combos.service';
import {
  toCinemaComboDto,
  type CinemaComboPageResponse,
  type CinemaComboResponse,
  type ListCinemaCombosQuery,
  type UpsertCinemaComboBody,
} from './cinema-combos.dto';

function auditContext({ userId }: AuthContext, req: Request): AuditContext {
  return { actorId: userId, ipAddress: req.ip, requestId: req.id ? String(req.id) : undefined };
}

export class CinemaCombosController {
  constructor(private readonly cinemaCombos: CinemaCombosService) {}

  async list(
    cinemaId: string,
    query: ListCinemaCombosQuery,
    auth: AuthContext,
  ): Promise<CinemaComboPageResponse> {
    const page = await this.cinemaCombos.list(cinemaId, query, auth);
    return PaginatedResponse.of({ ...page, items: page.items.map(toCinemaComboDto) });
  }

  async get(cinemaId: string, comboId: string, auth: AuthContext): Promise<CinemaComboResponse> {
    return SuccessResponse.of(
      toCinemaComboDto(await this.cinemaCombos.get(cinemaId, comboId, auth)),
    );
  }

  async upsert(
    cinemaId: string,
    comboId: string,
    body: UpsertCinemaComboBody,
    auth: AuthContext,
    req: Request,
  ): Promise<CinemaComboResponse> {
    const offering = await this.cinemaCombos.upsert(
      cinemaId,
      comboId,
      body,
      auth,
      auditContext(auth, req),
    );
    return SuccessResponse.of(toCinemaComboDto(offering));
  }

  async delete(cinemaId: string, comboId: string, auth: AuthContext, req: Request): Promise<void> {
    await this.cinemaCombos.delete(cinemaId, comboId, auth, auditContext(auth, req));
  }
}
