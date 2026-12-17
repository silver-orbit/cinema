import { defineRoutes, route } from '@/common/http';
import { z } from '@/openapi/zod';
import type { CatalogCinemaCombosController } from './catalog-cinema-combos.controller';
import {
  listPublicCinemaCombosQuerySchema,
  publicCinemaComboPageResponseSchema,
} from './catalog-cinema-combos.dto';

const params = z.object({ id: z.uuid().toLowerCase() });

export function catalogCinemaCombosRoutes(controller: CatalogCinemaCombosController) {
  return defineRoutes('/catalog/cinemas', 'Combos', [
    route({
      method: 'get',
      path: '/:id/combos',
      operationId: 'listCatalogCinemaCombos',
      summary: 'List public combo offerings for an active cinema',
      description:
        'Returns active catalog combos with active offerings at an active cinema, including server-computed `effectivePrice` (0 is valid; null override inherits catalog price). ' +
        'Returns 404 COMBO.NOT_FOUND when the cinema does not exist or is not active.',
      access: 'public',
      request: { params, query: listPublicCinemaCombosQuerySchema },
      response: publicCinemaComboPageResponseSchema,
      errors: [404],
      handler: ({ params, query }) => controller.list(params.id, query),
    }),
  ]);
}
