import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { AuthContext } from '@/common/auth';
import type { LayoutService } from '../services/layout.service';
import {
  toLayoutDto,
  toLayoutSummaryDto,
  type CopyBody,
  type DraftBody,
  type DeleteDraftQuery,
  type LayoutPageResponse,
  type ListLayoutsQuery,
  type PublishBody,
} from './layout.dto';

function actor(auth: AuthContext, req: Request) {
  return {
    actorId: auth.userId,
    ipAddress: req.ip,
    requestId: req.id ? String(req.id) : undefined,
  };
}

export class LayoutController {
  constructor(private readonly service: LayoutService) {}

  async list(
    roomId: string,
    query: ListLayoutsQuery,
    auth: AuthContext,
  ): Promise<LayoutPageResponse> {
    const page = await this.service.listVersions(roomId, query, auth);
    return PaginatedResponse.of({ ...page, items: page.items.map(toLayoutSummaryDto) });
  }

  async getVersion(id: string, auth: AuthContext) {
    return SuccessResponse.of(toLayoutDto(await this.service.getVersion(id, auth)));
  }

  async get(id: string) {
    const draft = await this.service.readDraft(id);
    return SuccessResponse.of({ draft: draft ? toLayoutDto(draft) : null });
  }

  async save(id: string, body: DraftBody, auth: AuthContext, req: Request) {
    return SuccessResponse.of(toLayoutDto(await this.service.save(id, body, actor(auth, req))));
  }

  async copy(id: string, body: CopyBody, auth: AuthContext, req: Request) {
    return SuccessResponse.of(
      toLayoutDto(await this.service.copyDraft(id, body.sourceLayoutId, actor(auth, req))),
    );
  }

  async delete(
    id: string,
    query: DeleteDraftQuery,
    auth: AuthContext,
    req: Request,
  ): Promise<void> {
    await this.service.deleteDraft(id, query, actor(auth, req));
  }

  async publish(id: string, body: PublishBody, auth: AuthContext, req: Request) {
    return SuccessResponse.of(toLayoutDto(await this.service.publish(id, body, actor(auth, req))));
  }
}
