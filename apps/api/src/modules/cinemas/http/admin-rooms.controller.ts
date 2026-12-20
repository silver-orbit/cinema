import type { AuthContext } from '@/common/auth';
import { auditContext, operator } from '@/modules/audit-logs';
import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { LayoutService } from '../services/layout.service';
import type { RoomsService } from '../services/rooms.service';
import {
  toLayoutDto,
  toLayoutSummaryDto,
  type CopyLayoutDraftBody,
  type DeleteLayoutDraftQuery,
  type DraftResponse,
  type LayoutPageResponse,
  type LayoutResponse,
  type ListLayoutsQuery,
  type PublishLayoutDraftBody,
  type SaveLayoutDraftBody,
} from './layout.dto';
import { toRoomDto, type RoomResponse, type UpdateRoomBody } from './rooms.dto';

export class AdminRoomsController {
  constructor(
    private readonly rooms: RoomsService,
    private readonly layouts: LayoutService,
  ) {}

  async get(id: string, auth: AuthContext): Promise<RoomResponse> {
    return SuccessResponse.of(toRoomDto(await this.rooms.get(id, auth)));
  }

  async update(
    id: string,
    body: UpdateRoomBody,
    auth: AuthContext,
    req: Request,
  ): Promise<RoomResponse> {
    return SuccessResponse.of(toRoomDto(await this.rooms.update(id, body, operator(auth, req))));
  }

  async delete(id: string, auth: AuthContext, req: Request): Promise<void> {
    await this.rooms.delete(id, operator(auth, req));
  }

  async listLayouts(
    roomId: string,
    query: ListLayoutsQuery,
    auth: AuthContext,
  ): Promise<LayoutPageResponse> {
    const page = await this.layouts.listVersions(roomId, query, auth);
    return PaginatedResponse.of({ ...page, items: page.items.map(toLayoutSummaryDto) });
  }

  async getDraft(id: string): Promise<DraftResponse> {
    const draft = await this.layouts.readDraft(id);
    return SuccessResponse.of({ draft: draft ? toLayoutDto(draft) : null });
  }

  async saveDraft(
    id: string,
    body: SaveLayoutDraftBody,
    auth: AuthContext,
    req: Request,
  ): Promise<LayoutResponse> {
    return SuccessResponse.of(
      toLayoutDto(await this.layouts.save(id, body, auditContext(auth, req))),
    );
  }

  async deleteDraft(
    id: string,
    query: DeleteLayoutDraftQuery,
    auth: AuthContext,
    req: Request,
  ): Promise<void> {
    await this.layouts.deleteDraft(id, query, auditContext(auth, req));
  }

  async copyDraft(
    id: string,
    body: CopyLayoutDraftBody,
    auth: AuthContext,
    req: Request,
  ): Promise<LayoutResponse> {
    return SuccessResponse.of(
      toLayoutDto(await this.layouts.copyDraft(id, body.sourceLayoutId, auditContext(auth, req))),
    );
  }

  async publishDraft(
    id: string,
    body: PublishLayoutDraftBody,
    auth: AuthContext,
    req: Request,
  ): Promise<LayoutResponse> {
    return SuccessResponse.of(
      toLayoutDto(await this.layouts.publish(id, body, auditContext(auth, req))),
    );
  }
}
