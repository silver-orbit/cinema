import { defineRoutes, route } from '@/common/http';
import { z } from '@/openapi/zod';
import type { AdminCinemaConcessionsController } from './admin-cinema-concessions.controller';
import {
  cinemaConcessionPageResponseSchema,
  cinemaConcessionResponseSchema,
  listCinemaConcessionsQuerySchema,
  upsertCinemaConcessionBodySchema,
} from './cinema-concessions.dto';

import { lowercaseIdParamsSchema as cinemaParams } from '@/common/requests';

const offeringParams = z.object({
  id: z.uuid().toLowerCase(),
  concessionId: z.uuid().toLowerCase(),
});

export function adminCinemaConcessionsRoutes(controller: AdminCinemaConcessionsController) {
  return defineRoutes('/admin/cinemas', 'Concessions', [
    route({
      method: 'get',
      path: '/:id/concessions',
      operationId: 'listCinemaConcessions',
      summary: 'List concession offerings of a cinema within caller scope (staff)',
      description:
        'Lists configured concession offerings for the cinema with `priceOverride` and server-computed `effectivePrice`. ' +
        'Returns 404 CONCESSION.NOT_FOUND when the cinema does not exist or is outside the caller cinema scope.',
      access: 'concessions:read',
      request: { params: cinemaParams, query: listCinemaConcessionsQuerySchema },
      response: cinemaConcessionPageResponseSchema,
      errors: [404],
      handler: ({ params, query, auth }) => controller.list(params.id, query, auth),
    }),
    route({
      method: 'get',
      path: '/:id/concessions/:concessionId',
      operationId: 'getCinemaConcession',
      summary: 'Read a cinema concession offering within caller scope (staff)',
      description:
        'Returns 404 CONCESSION.NOT_FOUND when the cinema is missing or outside caller scope, or when the offering does not exist.',
      access: 'concessions:read',
      request: { params: offeringParams },
      response: cinemaConcessionResponseSchema,
      errors: [404],
      handler: ({ params, auth }) => controller.get(params.id, params.concessionId, auth),
    }),
    route({
      method: 'put',
      path: '/:id/concessions/:concessionId',
      operationId: 'upsertCinemaConcession',
      summary: 'Configure a concession offering at a cinema (admin)',
      description:
        'Idempotently creates or updates the `(cinema, concession)` offering. `priceOverride: null` inherits the catalog price; `0` sets a valid zero price. ' +
        'Returns 404 CONCESSION.NOT_FOUND when the cinema or concession is missing or outside caller scope, or 422 CONCESSION.CINEMA_CLOSED when the cinema is closed.',
      access: 'concessions:manage',
      request: { params: offeringParams, body: upsertCinemaConcessionBodySchema },
      response: cinemaConcessionResponseSchema,
      errors: [404, 422],
      handler: ({ params, body, auth, req }) =>
        controller.upsert(params.id, params.concessionId, body, auth, req),
    }),
    route({
      method: 'delete',
      path: '/:id/concessions/:concessionId',
      operationId: 'deleteCinemaConcession',
      summary: 'Remove a concession offering from a cinema (admin)',
      description:
        'Removes only the cinema offering link without deleting the catalog concession. ' +
        'Returns 404 CONCESSION.NOT_FOUND when missing or outside scope, or 422 CONCESSION.CINEMA_CLOSED when the cinema is closed.',
      access: 'concessions:manage',
      request: { params: offeringParams },
      status: 204,
      errors: [404, 422],
      handler: ({ params, auth, req }) =>
        controller.delete(params.id, params.concessionId, auth, req),
    }),
  ]);
}
