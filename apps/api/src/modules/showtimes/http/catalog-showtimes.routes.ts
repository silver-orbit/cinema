import { defineRoutes, route } from '@/common/http';
import { screeningSeatInventoryResponseSchema } from './catalog-seats.dto';
import type { CatalogShowtimesController } from './catalog-showtimes.controller';
import {
  catalogShowtimePageResponseSchema,
  catalogShowtimeResponseSchema,
  listCatalogShowtimesQuerySchema,
} from './catalog-showtimes.dto';
import { publicPricesResponseSchema } from './showtimes.dto';

import { lowercaseIdParamsSchema as params } from '@/common/requests';

const VISIBILITY =
  'Lists published screenings until sales close, also before sales open, when the cinema and room are active with an active seat, the movie is published and its version active. ';

export function catalogShowtimesRoutes(controller: CatalogShowtimesController) {
  return defineRoutes('/catalog/showtimes', 'Showtimes', [
    route({
      method: 'get',
      path: '/:id/seats',
      operationId: 'getCatalogShowtimeSeats',
      summary: 'Get seat inventory and availability for a public screening',
      description:
        'Reads the layout version locked on the screening, including inactive seats as unavailable, ' +
        'paid unreleased seats as sold, and unexpired pending/pending_payment holds as held. ' +
        'Returns 404 SEAT.SHOWTIME_NOT_FOUND for hidden or unknown screenings.',
      access: 'public',
      request: { params },
      response: screeningSeatInventoryResponseSchema,
      errors: [404],
      handler: ({ params }) => controller.getScreeningInventory(params.id),
    }),
    route({
      method: 'get',
      path: '/:id/prices',
      operationId: 'getPublicShowtimePrices',
      summary: 'Get ticket prices by seat type',
      description:
        'Published screenings are visible before sales open and until sales close. Amounts are per whole seat in VND. Returns 404 for hidden screenings and 422 PRICING.NO_MATCH for a missing base price.',
      access: 'public',
      request: { params },
      response: publicPricesResponseSchema,
      errors: [404, 422],
      handler: ({ params }) => controller.publicPrices(params.id),
    }),
    route({
      method: 'get',
      path: '/',
      operationId: 'listCatalogShowtimes',
      summary: 'List public screenings',
      description:
        VISIBILITY +
        'Ordered by start time. Hidden screenings are left out before counting. isOnSale tells whether seats can be held now.',
      access: 'public',
      request: { query: listCatalogShowtimesQuerySchema },
      response: catalogShowtimePageResponseSchema,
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
      response: catalogShowtimeResponseSchema,
      errors: [404],
      handler: ({ params }) => controller.get(params.id),
    }),
  ]);
}
