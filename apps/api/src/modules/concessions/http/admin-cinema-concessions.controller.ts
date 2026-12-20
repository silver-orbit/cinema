import type { AuthContext } from '@/common/auth';
import { operator } from '@/modules/audit-logs';
import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { CinemaConcessionsService } from '../services/cinema-concessions.service';
import {
  toCinemaConcessionDto,
  type CinemaConcessionPageResponse,
  type CinemaConcessionResponse,
  type ListCinemaConcessionsQuery,
  type UpsertCinemaConcessionBody,
} from './cinema-concessions.dto';

export class AdminCinemaConcessionsController {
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
      operator(auth, req),
    );
    return SuccessResponse.of(toCinemaConcessionDto(offering));
  }

  async delete(
    cinemaId: string,
    concessionId: string,
    auth: AuthContext,
    req: Request,
  ): Promise<void> {
    await this.cinemaConcessions.delete(cinemaId, concessionId, operator(auth, req));
  }
}
