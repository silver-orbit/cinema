import { SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { AuthContext } from '@/common/auth';
import type { LayoutService } from '../services/layout.service';
import { toLayoutDto, type DraftBody, type PublishBody } from './layout.dto';

function actor(auth: AuthContext, req: Request) {
  return {
    actorId: auth.userId,
    ipAddress: req.ip,
    requestId: req.id ? String(req.id) : undefined,
  };
}
export class LayoutController {
  constructor(private readonly service: LayoutService) {}
  async get(id: string) {
    const draft = await this.service.readDraft(id);
    return SuccessResponse.of({ draft: draft ? toLayoutDto(draft) : null });
  }
  async save(id: string, body: DraftBody, auth: AuthContext, req: Request) {
    return SuccessResponse.of(toLayoutDto(await this.service.save(id, body, actor(auth, req))));
  }
  async publish(id: string, body: PublishBody, auth: AuthContext, req: Request) {
    return SuccessResponse.of(toLayoutDto(await this.service.publish(id, body, actor(auth, req))));
  }
}
