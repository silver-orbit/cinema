import { defineRoutes, route } from '@/common/http';
import { z } from '@/openapi/zod';
import type { CatalogShowtimesController } from './catalog-showtimes.controller';
import {
  catalogShowtimePageResponse,
  catalogShowtimeResponse,
  listCatalogShowtimesQuery,
} from './catalog-showtimes.dto';

const params = z.object({ id: z.uuid().toLowerCase() });

const VISIBILITY =
  'Lists published screenings until sales close, also before sales open, when the cinema and room are active with an active seat, the movie is published and its version active. ';

export function catalogShowtimesRoutes(controller: CatalogShowtimesController) {
  return defineRoutes('/catalog/showtimes', 'Showtimes', [
    route({
      method: 'get',
      path: '/',
      operationId: 'listCatalogShowtimes',
      summary: 'List public screenings',
      description:
        VISIBILITY +
        'Ordered by start time. Hidden screenings are left out before counting. isOnSale tells whether seats can be held now.',
      access: 'public',
      request: { query: listCatalogShowtimesQuery },
      response: catalogShowtimePageResponse,
      handler: ({ query }) => controller.list(query),
    }),
    route({
      method: 'get',
      path: '/:id',
      operationId: 'getCatalogShowtime',
      summary: 'Get a public screening',
      description: VISIBILITY + 'Returns 404 SHOWTIME.NOT_FOUND for a hidden screening.',
      access: 'public',
      request: { params },
      response: catalogShowtimeResponse,
      errors: [404],
      handler: ({ params }) => controller.get(params.id),
    }),
  ]);
}
