import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { AuthContext } from '@/common/auth';
import type { AuditContext } from '@/modules/audit-logs';
import type { PriceListsService } from '../services/price-lists.service';
import {
  toPriceListDetailDto,
  toPriceListDto,
  type CreatePriceListBody,
  type ListPriceListsQuery,
  type PriceListDetailResponse,
  type PriceListPageResponse,
  type UpdatePriceListBody,
} from './price-lists.dto';

function auditContext({ userId }: AuthContext, req: Request): AuditContext {
  return { actorId: userId, ipAddress: req.ip, requestId: req.id ? String(req.id) : undefined };
}

export class PriceListsController {
  constructor(private readonly priceLists: PriceListsService) {}

  async list(query: ListPriceListsQuery): Promise<PriceListPageResponse> {
    const page = await this.priceLists.list(query);
    return PaginatedResponse.of({ ...page, items: page.items.map(toPriceListDto) });
  }

  async get(id: string): Promise<PriceListDetailResponse> {
    return SuccessResponse.of(toPriceListDetailDto(await this.priceLists.get(id)));
  }

  async create(
    { validTo, ...body }: CreatePriceListBody,
    auth: AuthContext,
    req: Request,
  ): Promise<PriceListDetailResponse> {
    const list = await this.priceLists.create(
      { ...body, validTo: validTo ?? null },
      auditContext(auth, req),
    );
    return SuccessResponse.of(toPriceListDetailDto(list));
  }

  async update(
    id: string,
    body: UpdatePriceListBody,
    auth: AuthContext,
    req: Request,
  ): Promise<PriceListDetailResponse> {
    const list = await this.priceLists.update(id, body, auditContext(auth, req));
    return SuccessResponse.of(toPriceListDetailDto(list));
  }

  async delete(id: string, auth: AuthContext, req: Request): Promise<void> {
    await this.priceLists.delete(id, auditContext(auth, req));
  }
}
