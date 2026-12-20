import { defineRoutes, route } from '@/common/http';
import { z } from '@/openapi/zod';
import {
  listPublicCinemaConcessionsQuerySchema,
  publicCinemaConcessionPageResponseSchema,
} from './catalog-cinema-concessions.dto';
import type { CatalogCinemasController } from './catalog-cinemas.controller';
import {
  cinemaPublicDetailResponseSchema,
  cinemaPublicPageResponseSchema,
  listCatalogCinemasQuerySchema,
} from './catalog-cinemas.dto';
// The controller returns the same 404 for malformed and hidden slugs.
const params = z.object({ slug: z.string().max(200) });

const VISIBILITY =
  'Only active cinemas, chain-wide and never restricted by staff cinema scope; draft, inactive and closed cinemas never appear. ';

import { lowercaseIdParamsSchema } from '@/common/requests';

export function catalogCinemasRoutes(controller: CatalogCinemasController) {
  return [
    defineRoutes('/catalog/cinemas', 'Cinemas', [
      route({
        method: 'get',
        path: '/',
        operationId: 'listCatalogCinemas',
        summary: 'List public cinemas',
        description:
          VISIBILITY +
          'Filters by q (name, slug, street address, ward or province) and exact province before counting. ' +
          'Sort by name or province (defaults to name:asc).',
        access: 'public',
        request: { query: listCatalogCinemasQuerySchema },
        response: cinemaPublicPageResponseSchema,
        handler: ({ query }) => controller.list(query),
      }),
      route({
        method: 'get',
        path: '/:slug',
        operationId: 'getCatalogCinema',
        summary: 'Get a public cinema by slug',
        description:
          VISIBILITY +
          'Includes address, contact phone, id/slug for screening lookup, and active auditorium summaries without seat layouts or internal codes. ' +
          'Returns 404 CINEMA.NOT_FOUND for hidden or unknown slugs.',
        access: 'public',
        request: { params },
        response: cinemaPublicDetailResponseSchema,
        errors: [404],
        handler: ({ params }) => controller.getBySlug(params.slug),
      }),
    ]),
    defineRoutes('/catalog/cinemas', 'Concessions', [
      route({
        method: 'get',
        path: '/:id/concessions',
        operationId: 'listCatalogCinemaConcessions',
        summary: 'List public concession offerings for an active cinema',
        description:
          'Optionally filter by type (food, drink or combo). Returns active catalog concessions with active offerings at an active cinema, including server-computed `effectivePrice` (0 is valid; null override inherits catalog price). ' +
          'Returns 404 CONCESSION.NOT_FOUND when the cinema does not exist or is not active.',
        access: 'public',
        request: { params: lowercaseIdParamsSchema, query: listPublicCinemaConcessionsQuerySchema },
        response: publicCinemaConcessionPageResponseSchema,
        errors: [404],
        handler: ({ params, query }) => controller.listConcessions(params.id, query),
      }),
    ]),
  ];
}
