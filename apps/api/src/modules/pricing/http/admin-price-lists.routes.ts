import { defineRoutes, route } from '@/common/http';
import type { AdminPriceListsController } from './admin-price-lists.controller';
import {
  createPriceListBodySchema,
  listPriceListsQuerySchema,
  priceListDetailResponseSchema,
  priceListPageResponseSchema,
  updatePriceListBodySchema,
} from './price-lists.dto';

import { lowercaseIdParamsSchema as params } from '@/common/requests';

const ERRORS =
  'Returns 404 PRICE_LIST.CINEMA_NOT_FOUND for an unknown or closed cinema, 404 PRICE_LIST.SEAT_TYPE_NOT_FOUND naming every unknown seat type, ' +
  '409 PRICE_LIST.OVERLAP when another active list of the same scope (the same cinema, or chain-wide) shares a date';

const IN_USE =
  '409 PRICE_LIST.IN_USE when a published screening still on sale would be left without a base price for one of its seat types';

export function adminPriceListsRoutes(controller: AdminPriceListsController) {
  return defineRoutes('/admin/price-lists', 'Pricing', [
    route({
      method: 'get',
      path: '/',
      operationId: 'listPriceLists',
      summary: 'List price lists (admin)',
      description:
        'Filters by cinemaId, scope (chain or cinema), active and a business date inside the range. Newest ranges first.',
      access: 'price-lists:manage',
      request: { query: listPriceListsQuerySchema },
      response: priceListPageResponseSchema,
      handler: ({ query }) => controller.list(query),
    }),
    route({
      method: 'post',
      path: '/',
      operationId: 'createPriceList',
      summary: 'Create a price list (admin)',
      description:
        'cinemaId null applies to the whole chain and validTo null never ends; both dates are inclusive business dates. ' +
        'A cinema list and the chain list may share dates; the cinema wins per component. ' +
        ERRORS +
        '.',
      access: 'price-lists:manage',
      request: { body: createPriceListBodySchema },
      response: priceListDetailResponseSchema,
      status: 201,
      errors: [404, 409],
      handler: ({ body, auth, req }) => controller.create(body, auth, req),
    }),
    route({
      method: 'get',
      path: '/:id',
      operationId: 'getPriceList',
      summary: 'Read a price list with its four groups (admin)',
      access: 'price-lists:manage',
      request: { params },
      response: priceListDetailResponseSchema,
      errors: [404],
      handler: ({ params }) => controller.get(params.id),
    }),
    route({
      method: 'patch',
      path: '/:id',
      operationId: 'updatePriceList',
      summary: 'Update a price list (admin)',
      description:
        'Missing fields and groups are kept; a sent group replaces its rows and [] clears it. ' +
        'The result is checked as a whole. Returns 404 PRICE_LIST.NOT_FOUND, 422 PRICE_LIST.INVALID_DATES when validTo ends before validFrom, ' +
        ERRORS +
        ', and ' +
        IN_USE +
        '. Prices already on orders never change.',
      access: 'price-lists:manage',
      request: { params, body: updatePriceListBodySchema },
      response: priceListDetailResponseSchema,
      errors: [404, 409, 422],
      handler: ({ params, body, auth, req }) => controller.update(params.id, body, auth, req),
    }),
    route({
      method: 'delete',
      path: '/:id',
      operationId: 'deletePriceList',
      summary: 'Delete a price list (admin)',
      description:
        'Returns 404 PRICE_LIST.NOT_FOUND and ' + IN_USE + '. Deactivate it to keep the history.',
      access: 'price-lists:manage',
      request: { params },
      status: 204,
      errors: [404, 409],
      handler: ({ params, auth, req }) => controller.delete(params.id, auth, req),
    }),
  ]);
}
