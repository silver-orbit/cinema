import { defineRoutes, route } from '@/common/http';
import { z } from '@/openapi/zod';
import type { CombosController } from './combos.controller';
import {
  comboPageResponseSchema,
  comboResponseSchema,
  createComboBodySchema,
  listCombosQuerySchema,
  updateComboBodySchema,
} from './combos.dto';

const params = z.object({ id: z.uuid().toLowerCase() });

export function combosRoutes(combos: CombosController) {
  return defineRoutes('/combos', 'Combos', [
    route({
      method: 'get',
      path: '/',
      operationId: 'listCombos',
      summary: 'List combo catalog items (staff)',
      description:
        'Filters by q (code or name) and status. Sort by createdAt, code, name or price.',
      access: 'combos:read',
      request: { query: listCombosQuerySchema },
      response: comboPageResponseSchema,
      handler: ({ query }) => combos.list(query),
    }),
    route({
      method: 'post',
      path: '/',
      operationId: 'createCombo',
      summary: 'Create a combo catalog item (admin)',
      description:
        'Normalizes `code` to upper case. `price` is a non-negative VND integer and `status` defaults to `active`. ' +
        'Returns 409 COMBO.CODE_TAKEN when the code already exists.',
      access: 'combos:manage',
      request: { body: createComboBodySchema },
      response: comboResponseSchema,
      status: 201,
      errors: [409],
      handler: ({ body, auth, req }) => combos.create(body, auth, req),
    }),
    route({
      method: 'get',
      path: '/:id',
      operationId: 'getCombo',
      summary: 'Read a combo catalog item (staff)',
      description: 'Returns 404 COMBO.NOT_FOUND when the combo does not exist.',
      access: 'combos:read',
      request: { params },
      response: comboResponseSchema,
      errors: [404],
      handler: ({ params }) => combos.get(params.id),
    }),
    route({
      method: 'patch',
      path: '/:id',
      operationId: 'updateCombo',
      summary: 'Update combo catalog details or status (admin)',
      description:
        'Missing fields are kept and null clears description or imageUrl. Setting `status` to `inactive` stops new sales ' +
        'without removing cinema offerings. Returns 404 COMBO.NOT_FOUND or 409 COMBO.CODE_TAKEN.',
      access: 'combos:manage',
      request: { params, body: updateComboBodySchema },
      response: comboResponseSchema,
      errors: [404, 409],
      handler: ({ params, body, auth, req }) => combos.update(params.id, body, auth, req),
    }),
    route({
      method: 'delete',
      path: '/:id',
      operationId: 'deleteCombo',
      summary: 'Delete an unreferenced combo catalog item (admin)',
      description:
        'Returns 404 COMBO.NOT_FOUND when missing, or 409 COMBO.IN_USE when referenced by cinema combo offerings or historical records.',
      access: 'combos:manage',
      request: { params },
      status: 204,
      errors: [404, 409],
      handler: ({ params, auth, req }) => combos.delete(params.id, auth, req),
    }),
  ]);
}
