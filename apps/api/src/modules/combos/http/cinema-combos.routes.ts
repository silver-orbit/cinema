import { defineRoutes, route } from '@/common/http';
import { z } from '@/openapi/zod';
import type { CinemaCombosController } from './cinema-combos.controller';
import {
  cinemaComboPageResponseSchema,
  cinemaComboResponseSchema,
  listCinemaCombosQuerySchema,
  upsertCinemaComboBodySchema,
} from './cinema-combos.dto';

const cinemaParams = z.object({ id: z.uuid().toLowerCase() });
const offeringParams = z.object({
  id: z.uuid().toLowerCase(),
  comboId: z.uuid().toLowerCase(),
});

export function cinemaCombosRoutes(controller: CinemaCombosController) {
  return defineRoutes('/cinemas', 'Combos', [
    route({
      method: 'get',
      path: '/:id/combos',
      operationId: 'listCinemaCombos',
      summary: 'List combo offerings of a cinema within caller scope (staff)',
      description:
        'Lists configured combo offerings for the cinema with `priceOverride` and server-computed `effectivePrice`. ' +
        'Returns 404 COMBO.NOT_FOUND when the cinema does not exist or is outside the caller cinema scope.',
      access: 'combos:read',
      request: { params: cinemaParams, query: listCinemaCombosQuerySchema },
      response: cinemaComboPageResponseSchema,
      errors: [404],
      handler: ({ params, query, auth }) => controller.list(params.id, query, auth),
    }),
    route({
      method: 'get',
      path: '/:id/combos/:comboId',
      operationId: 'getCinemaCombo',
      summary: 'Read a cinema combo offering within caller scope (staff)',
      description:
        'Returns 404 COMBO.NOT_FOUND when the cinema is missing or outside caller scope, or when the offering does not exist.',
      access: 'combos:read',
      request: { params: offeringParams },
      response: cinemaComboResponseSchema,
      errors: [404],
      handler: ({ params, auth }) => controller.get(params.id, params.comboId, auth),
    }),
    route({
      method: 'put',
      path: '/:id/combos/:comboId',
      operationId: 'upsertCinemaCombo',
      summary: 'Configure a combo offering at a cinema (admin)',
      description:
        'Idempotently creates or updates the `(cinema, combo)` offering. `priceOverride: null` inherits the catalog price; `0` sets a valid zero price. ' +
        'Returns 404 COMBO.NOT_FOUND when the cinema or combo is missing or outside caller scope, or 422 COMBO.CINEMA_CLOSED when the cinema is closed.',
      access: 'combos:manage',
      request: { params: offeringParams, body: upsertCinemaComboBodySchema },
      response: cinemaComboResponseSchema,
      errors: [404, 422],
      handler: ({ params, body, auth, req }) =>
        controller.upsert(params.id, params.comboId, body, auth, req),
    }),
    route({
      method: 'delete',
      path: '/:id/combos/:comboId',
      operationId: 'deleteCinemaCombo',
      summary: 'Remove a combo offering from a cinema (admin)',
      description:
        'Removes only the cinema offering link without deleting the catalog combo. ' +
        'Returns 404 COMBO.NOT_FOUND when missing or outside scope, 409 COMBO.IN_USE if referenced by existing records, or 422 COMBO.CINEMA_CLOSED when the cinema is closed.',
      access: 'combos:manage',
      request: { params: offeringParams },
      status: 204,
      errors: [404, 409, 422],
      handler: ({ params, auth, req }) => controller.delete(params.id, params.comboId, auth, req),
    }),
  ]);
}
