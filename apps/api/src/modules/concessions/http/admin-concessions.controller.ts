import type { AuthContext } from '@/common/auth';
import { auditContext } from '@/modules/audit-logs';
import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { ConcessionsService } from '../services/concessions.service';
import {
  toConcessionDto,
  type ConcessionPageResponse,
  type ConcessionResponse,
  type CreateConcessionBody,
  type ListConcessionsQuery,
  type UpdateConcessionBody,
} from './concessions.dto';

export class AdminConcessionsController {
  constructor(private readonly concessions: ConcessionsService) {}

  async list(query: ListConcessionsQuery): Promise<ConcessionPageResponse> {
    const page = await this.concessions.list(query);
    return PaginatedResponse.of({ ...page, items: page.items.map(toConcessionDto) });
  }

  async get(id: string): Promise<ConcessionResponse> {
    return SuccessResponse.of(toConcessionDto(await this.concessions.get(id)));
  }

  async create(
    body: CreateConcessionBody,
    auth: AuthContext,
    req: Request,
  ): Promise<ConcessionResponse> {
    return SuccessResponse.of(
      toConcessionDto(await this.concessions.create(body, auditContext(auth, req))),
    );
  }

  async update(
    id: string,
    body: UpdateConcessionBody,
    auth: AuthContext,
    req: Request,
  ): Promise<ConcessionResponse> {
    return SuccessResponse.of(
      toConcessionDto(await this.concessions.update(id, body, auditContext(auth, req))),
    );
  }

  async delete(id: string, auth: AuthContext, req: Request): Promise<void> {
    await this.concessions.delete(id, auditContext(auth, req));
  }
}
