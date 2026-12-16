import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { AuthContext } from '@/common/auth';
import type { AuditContext } from '@/modules/audit-logs';
import type { CombosService } from '../services/combos.service';
import {
  toComboDto,
  type ComboPageResponse,
  type ComboResponse,
  type CreateComboBody,
  type ListCombosQuery,
  type UpdateComboBody,
} from './combos.dto';

function auditContext({ userId }: AuthContext, req: Request): AuditContext {
  return { actorId: userId, ipAddress: req.ip, requestId: req.id ? String(req.id) : undefined };
}

export class CombosController {
  constructor(private readonly combos: CombosService) {}

  async list(query: ListCombosQuery): Promise<ComboPageResponse> {
    const page = await this.combos.list(query);
    return PaginatedResponse.of({ ...page, items: page.items.map(toComboDto) });
  }

  async get(id: string): Promise<ComboResponse> {
    return SuccessResponse.of(toComboDto(await this.combos.get(id)));
  }

  async create(body: CreateComboBody, auth: AuthContext, req: Request): Promise<ComboResponse> {
    return SuccessResponse.of(
      toComboDto(await this.combos.create(body, auditContext(auth, req))),
    );
  }

  async update(
    id: string,
    body: UpdateComboBody,
    auth: AuthContext,
    req: Request,
  ): Promise<ComboResponse> {
    return SuccessResponse.of(
      toComboDto(await this.combos.update(id, body, auditContext(auth, req))),
    );
  }

  async delete(id: string, auth: AuthContext, req: Request): Promise<void> {
    await this.combos.delete(id, auditContext(auth, req));
  }
}
