import { defineRoutes, route } from '@/common/http';
import { lowercaseIdParamsSchema as params } from '@/common/requests';
import type { AdminRoomsController } from './admin-rooms.controller';
import {
  copyLayoutDraftBodySchema,
  deleteLayoutDraftQuerySchema,
  draftResponseSchema,
  layoutPageResponseSchema,
  layoutResponseSchema,
  listLayoutsQuerySchema,
  publishLayoutDraftBodySchema,
  saveLayoutDraftBodySchema,
} from './layout.dto';
import { roomResponseSchema, updateRoomBodySchema } from './rooms.dto';

export function adminRoomsRoutes(controller: AdminRoomsController) {
  return [
    defineRoutes('/admin/rooms', 'Rooms', [
      route({
        method: 'get',
        path: '/:id',
        operationId: 'getRoom',
        summary: 'Read a room within caller scope (staff)',
        description:
          'Returns 404 ROOM.NOT_FOUND when missing or outside the caller cinema scope. ' +
          'Includes the published layout summary and sellable flag.',
        access: 'rooms:read',
        request: { params },
        response: roomResponseSchema,
        errors: [404],
        handler: ({ params, auth }) => controller.get(params.id, auth),
      }),
      route({
        method: 'patch',
        path: '/:id',
        operationId: 'updateRoom',
        summary: 'Update room details, capabilities or status (admin)',
        description:
          'Status transitions follow draft → active ↔ inactive → closed; closed is terminal. ' +
          'Activating requires a published layout with at least one active seat. ' +
          'Returns 404 ROOM.NOT_FOUND, 409 ROOM.CODE_TAKEN or ROOM.SCHEDULED when deactivating, closing or removing a format required by running/upcoming screenings, ' +
          'and 422 ROOM.CLOSED, ROOM.INVALID_STATUS_TRANSITION, ROOM.NO_PUBLISHED_LAYOUT or ROOM.EMPTY_LAYOUT.',
        access: 'rooms:manage',
        request: { params, body: updateRoomBodySchema },
        response: roomResponseSchema,
        errors: [404, 409, 422],
        handler: ({ params, body, auth, req }) => controller.update(params.id, body, auth, req),
      }),
      route({
        method: 'delete',
        path: '/:id',
        operationId: 'deleteRoom',
        summary: 'Delete a draft room (admin)',
        description:
          'Returns 404 ROOM.NOT_FOUND, 409 ROOM.IN_USE when referenced by layouts or screenings, ' +
          'and 422 ROOM.CLOSED or ROOM.NOT_DRAFT when not in draft status.',
        access: 'rooms:manage',
        request: { params },
        status: 204,
        errors: [404, 409, 422],
        handler: ({ params, auth, req }) => controller.delete(params.id, auth, req),
      }),
    ]),
    defineRoutes('/admin/rooms', 'Room layouts', [
      route({
        method: 'get',
        path: '/:id/layouts',
        operationId: 'listRoomLayouts',
        summary: 'List layout versions of a room within caller scope (staff)',
        description:
          'Returns layout versions ordered from newest version to oldest, including status, publishedAt, grid dimensions, active seatCount and capacity. ' +
          'Returns 404 LAYOUT.ROOM_NOT_FOUND when the room does not exist or is outside the caller cinema scope.',
        access: 'layouts:read',
        request: { params, query: listLayoutsQuerySchema },
        response: layoutPageResponseSchema,
        errors: [404],
        handler: ({ params, query, auth }) => controller.listLayouts(params.id, query, auth),
      }),
      route({
        method: 'get',
        path: '/:id/layout-draft',
        operationId: 'getLayoutDraft',
        summary: 'Read the current draft or null (admin)',
        access: 'layouts:manage',
        request: { params },
        response: draftResponseSchema,
        errors: [404],
        handler: ({ params }) => controller.getDraft(params.id),
      }),
      route({
        method: 'put',
        path: '/:id/layout-draft',
        operationId: 'saveLayoutDraft',
        summary: 'Replace all seats in a room draft (admin)',
        description:
          'Send both expected fields as null for creation, otherwise echo the draft id and updatedAt. Stale edits return 409 LAYOUT.CHANGED. Use zero-based left anchors. Omit aisles. Empty drafts are allowed. Returns 404 LAYOUT.ROOM_NOT_FOUND, 409 LAYOUT.CLOSED or 422 LAYOUT.INVALID_SEAT at seats.i for placement errors or seats.i.seatTypeCode for unknown types.',
        access: 'layouts:manage',
        request: { params, body: saveLayoutDraftBodySchema },
        response: layoutResponseSchema,
        errors: [404, 409, 422],
        handler: ({ params, body, auth, req }) => controller.saveDraft(params.id, body, auth, req),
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
        request: { params, query: deleteLayoutDraftQuerySchema },
        status: 204,
        errors: [404, 409],
        handler: ({ params, query, auth, req }) =>
          controller.deleteDraft(params.id, query, auth, req),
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
        request: { params, body: copyLayoutDraftBodySchema },
        response: layoutResponseSchema,
        status: 201,
        errors: [404, 409, 422],
        handler: ({ params, body, auth, req }) => controller.copyDraft(params.id, body, auth, req),
      }),
      route({
        method: 'post',
        path: '/:id/layout-draft/publish',
        operationId: 'publishLayoutDraft',
        summary: 'Publish the room draft and retire the previous layout (admin)',
        description:
          'Echo the saved draft id and updatedAt. Stale edits return 409 LAYOUT.CHANGED. Returns 404 LAYOUT.ROOM_NOT_FOUND or LAYOUT.DRAFT_NOT_FOUND, 409 LAYOUT.CLOSED, 422 LAYOUT.EMPTY or LAYOUT.INVALID_SEAT.',
        access: 'layouts:manage',
        request: { params, body: publishLayoutDraftBodySchema },
        response: layoutResponseSchema,
        errors: [404, 409, 422],
        handler: ({ params, body, auth, req }) =>
          controller.publishDraft(params.id, body, auth, req),
      }),
    ]),
  ];
}
