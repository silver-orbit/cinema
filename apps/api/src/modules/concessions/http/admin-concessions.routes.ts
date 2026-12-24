import { defineRoutes, route } from '@/common/http';
import type { AdminConcessionsController } from './admin-concessions.controller';
import {
  concessionPageResponseSchema,
  concessionResponseSchema,
  createConcessionBodySchema,
  listConcessionsQuerySchema,
  updateConcessionBodySchema,
} from './concessions.dto';

import { lowercaseIdParamsSchema as params } from '@/common/requests';

export function adminConcessionsRoutes(concessions: AdminConcessionsController) {
  return defineRoutes('/admin/concessions', 'Concessions', [
    route({
      method: 'get',
      path: '/',
      operationId: 'listConcessions',
      summary: 'List concession catalog items (staff)',
      description:
        'Filters by q (code or name), type and status. Sort by createdAt, code, name or price.',
      access: 'concessions:read',
      request: { query: listConcessionsQuerySchema },
      response: concessionPageResponseSchema,
      handler: ({ query }) => concessions.list(query),
    }),
    route({
      method: 'post',
      path: '/',
      operationId: 'createConcession',
      summary: 'Create a concession catalog item (admin)',
      description:
        'Normalizes `code` to upper case. `type` defaults to `combo`. `price` is a non-negative VND integer and `status` defaults to `active`. ' +
        'Returns 409 CONCESSION.CODE_TAKEN when the code already exists.',
      access: 'concessions:manage',
      request: { body: createConcessionBodySchema },
      response: concessionResponseSchema,
      status: 201,
      errors: [409],
      handler: ({ body, auth, req }) => concessions.create(body, auth, req),
    }),
    route({
      method: 'get',
      path: '/:id',
      operationId: 'getConcession',
      summary: 'Read a concession catalog item (staff)',
      description: 'Returns 404 CONCESSION.NOT_FOUND when the concession does not exist.',
      access: 'concessions:read',
      request: { params },
      response: concessionResponseSchema,
      errors: [404],
      handler: ({ params }) => concessions.get(params.id),
    }),
    route({
      method: 'patch',
      path: '/:id',
      operationId: 'updateConcession',
      summary: 'Update concession catalog details or status (admin)',
      description:
        'Missing fields are kept and null clears description or imageUrl. Setting `status` to `inactive` stops new sales ' +
        'without removing cinema offerings. Returns 404 CONCESSION.NOT_FOUND or 409 CONCESSION.CODE_TAKEN.',
      access: 'concessions:manage',
      request: { params, body: updateConcessionBodySchema },
      response: concessionResponseSchema,
      errors: [404, 409],
      handler: ({ params, body, auth, req }) => concessions.update(params.id, body, auth, req),
    }),
    route({
      method: 'delete',
      path: '/:id',
      operationId: 'deleteConcession',
      summary: 'Delete an unreferenced concession catalog item (admin)',
      description:
        'Returns 404 CONCESSION.NOT_FOUND when missing, or 409 CONCESSION.IN_USE when referenced by cinema concession offerings or historical records.',
      access: 'concessions:manage',
      request: { params },
      status: 204,
      errors: [404, 409],
      handler: ({ params, auth, req }) => concessions.delete(params.id, auth, req),
    }),
  ]);
}
