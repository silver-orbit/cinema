import { defineRoutes, route } from '@/common/http';
import { lowercaseIdParamsSchema as params } from '@/common/requests';
import type { AdminLayoutsController } from './admin-layouts.controller';
import { layoutResponseSchema } from './layout.dto';

export function adminLayoutsRoutes(controller: AdminLayoutsController) {
  return defineRoutes('/admin/room-layouts', 'Room layouts', [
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
      response: layoutResponseSchema,
      errors: [404],
      handler: ({ params, auth }) => controller.get(params.id, auth),
    }),
  ]);
}
