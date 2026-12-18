import { defineRoutes, route } from '@/common/http';
import { z } from '@/openapi/zod';
import type { CatalogCinemaConcessionsController } from './catalog-cinema-concessions.controller';
import {
  listPublicCinemaConcessionsQuerySchema,
  publicCinemaConcessionPageResponseSchema,
} from './catalog-cinema-concessions.dto';

const params = z.object({ id: z.uuid().toLowerCase() });

export function catalogCinemaConcessionsRoutes(controller: CatalogCinemaConcessionsController) {
  return defineRoutes('/catalog/cinemas', 'Concessions', [
    route({
      method: 'get',
      path: '/:id/concessions',
      operationId: 'listCatalogCinemaConcessions',
      summary: 'List public concession offerings for an active cinema',
      description:
        'Optionally filter by type (food, drink or combo). Returns active catalog concessions with active offerings at an active cinema, including server-computed `effectivePrice` (0 is valid; null override inherits catalog price). ' +
        'Returns 404 CONCESSION.NOT_FOUND when the cinema does not exist or is not active.',
      access: 'public',
      request: { params, query: listPublicCinemaConcessionsQuerySchema },
      response: publicCinemaConcessionPageResponseSchema,
      errors: [404],
      handler: ({ params, query }) => controller.list(params.id, query),
    }),
  ]);
}
