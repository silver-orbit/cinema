import { defineRoutes, route } from '@/common/http';
import { z } from '@/openapi/zod';
import type { LayoutController } from './layout.controller';
import {
  copyBody,
  deleteDraftQuery,
  draftBody,
  draftResponse,
  layoutPageResponse,
  layoutResponse,
  listLayoutsQuery,
  publishBody,
} from './layout.dto';

const params = z.object({ id: z.uuid().toLowerCase() });
const TAG = 'Room layouts';

export function layoutRoutes(controller: LayoutController) {
  return defineRoutes('/rooms', TAG, [
    route({
      method: 'get',
      path: '/:id/layouts',
      operationId: 'listRoomLayouts',
      summary: 'List layout versions of a room within caller scope (staff)',
      description:
        'Returns layout versions ordered from newest version to oldest, including status, publishedAt, grid dimensions, active seatCount and capacity. ' +
        'Returns 404 LAYOUT.ROOM_NOT_FOUND when the room does not exist or is outside the caller cinema scope.',
      access: 'layouts:read',
      request: { params, query: listLayoutsQuery },
      response: layoutPageResponse,
      errors: [404],
      handler: ({ params, query, auth }) => controller.list(params.id, query, auth),
    }),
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
      method: 'delete',
      path: '/:id/layout-draft',
      operationId: 'deleteLayoutDraft',
      summary: 'Delete the current layout draft of a room (admin)',
      description:
        'Returns 409 LAYOUT.CHANGED if the draft ID or timestamp has changed. Deletes only the draft layout and its seats; published and retired layouts remain intact. ' +
        'Returns 404 LAYOUT.ROOM_NOT_FOUND or LAYOUT.DRAFT_NOT_FOUND, or 409 LAYOUT.CLOSED when the cinema or room is closed.',
      access: 'layouts:manage',
      request: { params, query: deleteDraftQuery },
      status: 204,
      errors: [404, 409],
      handler: ({ params, query, auth, req }) => controller.delete(params.id, query, auth, req),
    }),
    route({
      method: 'post',
      path: '/:id/layout-draft/copy',
      operationId: 'copyLayoutDraft',
      summary: 'Copy an existing room layout version into a new draft (admin)',
      description:
        'Copies grid dimensions and seats from a previous version of the same room into a new draft version, leaving the source layout unchanged. ' +
        'Returns 404 LAYOUT.ROOM_NOT_FOUND or LAYOUT.NOT_FOUND (including when sourceLayoutId belongs to another room), ' +
        '409 LAYOUT.DRAFT_EXISTS when a draft already exists or LAYOUT.CLOSED when the cinema or room is closed, ' +
        'or 422 LAYOUT.INVALID_GRID or LAYOUT.INVALID_SEAT.',
      access: 'layouts:manage',
      request: { params, body: copyBody },
      response: layoutResponse,
      status: 201,
      errors: [404, 409, 422],
      handler: ({ params, body, auth, req }) => controller.copy(params.id, body, auth, req),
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

export function roomLayoutRoutes(controller: LayoutController) {
  return defineRoutes('/room-layouts', TAG, [
    route({
      method: 'get',
      path: '/:id',
      operationId: 'getRoomLayout',
      summary: 'Read a room layout version with seats within caller scope (staff)',
      description:
        'Returns layout metadata and full seat list for the viewer. ' +
        'Returns 404 LAYOUT.NOT_FOUND when missing or outside the caller cinema scope.',
      access: 'layouts:read',
      request: { params },
      response: layoutResponse,
      errors: [404],
      handler: ({ params, auth }) => controller.getVersion(params.id, auth),
    }),
  ]);
}
