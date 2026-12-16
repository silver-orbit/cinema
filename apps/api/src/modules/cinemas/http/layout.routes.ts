import { defineRoutes, route } from '@/common/http';
import { z } from '@/openapi/zod';
import type { LayoutController } from './layout.controller';
import { publishBody, draftBody, draftResponse, layoutResponse } from './layout.dto';

const params = z.object({ id: z.uuid().toLowerCase() });
export function layoutRoutes(controller: LayoutController) {
  return defineRoutes('/rooms', 'Room layouts', [
    route({
      method: 'get',
      path: '/:id/layout-draft',
      operationId: 'getLayoutDraft',
      summary: 'Read the current draft or null (admin)',
      access: 'layouts:manage',
      request: { params },
      response: draftResponse,
      errors: [404],
      handler: ({ params }) => controller.get(params.id),
    }),
    route({
      method: 'put',
      path: '/:id/layout-draft',
      operationId: 'saveLayoutDraft',
      summary: 'Replace all seats in a room draft (admin)',
      description:
        'Send both expected fields as null for creation, otherwise echo the draft id and updatedAt. Stale edits return 409 LAYOUT.CHANGED. Use zero-based left anchors. Omit aisles. Empty drafts are allowed. Returns 404 LAYOUT.ROOM_NOT_FOUND, 409 LAYOUT.CLOSED or 422 LAYOUT.INVALID_SEAT at seats.i for placement errors or seats.i.seatTypeCode for unknown types.',
      access: 'layouts:manage',
      request: { params, body: draftBody },
      response: layoutResponse,
      errors: [404, 409, 422],
      handler: ({ params, body, auth, req }) => controller.save(params.id, body, auth, req),
    }),
    route({
      method: 'post',
      path: '/:id/layout-draft/publish',
      operationId: 'publishLayoutDraft',
      summary: 'Publish the room draft and retire the previous layout (admin)',
      description:
        'Echo the saved draft id and updatedAt. Stale edits return 409 LAYOUT.CHANGED. Returns 404 LAYOUT.ROOM_NOT_FOUND or LAYOUT.DRAFT_NOT_FOUND, 409 LAYOUT.CLOSED, 422 LAYOUT.EMPTY or LAYOUT.INVALID_SEAT.',
      access: 'layouts:manage',
      request: { params, body: publishBody },
      response: layoutResponse,
      errors: [404, 409, 422],
      handler: ({ params, body, auth, req }) => controller.publish(params.id, body, auth, req),
    }),
  ]);
}
