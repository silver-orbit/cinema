import { defineRoutes, route } from '@/common/http';
import { noStore } from '@/common/middlewares';
import type { AdminReportsController } from './admin-reports.controller';
import {
  cinemaReportResponseSchema,
  concessionReportQuerySchema,
  concessionReportResponseSchema,
  movieReportPageResponseSchema,
  movieReportQuerySchema,
  reportOverviewResponseSchema,
  reportQuerySchema,
  timeSlotReportResponseSchema,
} from './reports.dto';

export function adminReportsRoutes(controller: AdminReportsController) {
  return defineRoutes('/admin/reports', 'Reports', [
    route({
      method: 'get',
      path: '/overview',
      operationId: 'getReportOverview',
      summary: 'Get revenue, ticket sales and occupancy overview',
      description:
        'Aggregates by screening business date (`showtimes.show_date`, starting at 05:00 in Vietnam). ' +
        'Revenue includes paid ticket and concession amounts plus retained cancellation amounts (excluding late payments). ' +
        'Couple seats count as 1 ticket and 2 seats sold. ' +
        'Returns the selected range summary, the immediately preceding period of equal length, and a daily breakdown.',
      access: 'reports:read',
      before: [noStore],
      request: { query: reportQuerySchema },
      response: reportOverviewResponseSchema,
      errors: [404],
      handler: ({ query, auth }) => controller.overview(query, auth),
    }),
    route({
      method: 'get',
      path: '/cinemas',
      operationId: 'getReportCinemas',
      summary: 'Compare revenue, ticket sales and occupancy across cinemas',
      description:
        'Admin only; other roles receive 403. Uses the same business date filter and formulas as overview. ' +
        'Cinemas with published screenings and no sales still appear with zero values.',
      access: 'reports:read',
      before: [noStore],
      request: { query: reportQuerySchema },
      response: cinemaReportResponseSchema,
      errors: [404],
      handler: ({ query, auth }) => controller.cinemas(query, auth),
    }),
    route({
      method: 'get',
      path: '/movies',
      operationId: 'getReportMovies',
      summary: 'Rank movies by revenue, tickets sold or occupancy rate',
      description:
        'Uses the same business date filter and formulas as overview. ' +
        'Movies with published screenings and no sales still appear with zero values. ' +
        'Ties are broken deterministically by movie title, then ID.',
      access: 'reports:read',
      before: [noStore],
      request: { query: movieReportQuerySchema },
      response: movieReportPageResponseSchema,
      errors: [404],
      handler: ({ query, auth }) => controller.movies(query, auth),
    }),
    route({
      method: 'get',
      path: '/time-slots',
      operationId: 'getReportTimeSlots',
      summary: 'Get ticket sales and occupancy by weekday and time slot',
      description:
        'Groups published screenings by ISO weekday (1 = Monday to 7 = Sunday) of business date and start time slot in Vietnam ' +
        '(morning: 05:00-11:59, afternoon: 12:00-16:59, evening: 17:00-20:59, night: 21:00-04:59). ' +
        'Only cells with at least one published screening are returned.',
      access: 'reports:read',
      before: [noStore],
      request: { query: reportQuerySchema },
      response: timeSlotReportResponseSchema,
      errors: [404],
      handler: ({ query, auth }) => controller.timeSlots(query, auth),
    }),
    route({
      method: 'get',
      path: '/concessions',
      operationId: 'getReportConcessions',
      summary: 'Get top-selling concessions by quantity and revenue',
      description:
        'Aggregates concession items from paid orders only (cancelled orders are excluded). ' +
        'Sorted by quantity descending, with ties broken by name then ID.',
      access: 'reports:read',
      before: [noStore],
      request: { query: concessionReportQuerySchema },
      response: concessionReportResponseSchema,
      errors: [404],
      handler: ({ query, auth }) => controller.concessions(query, auth),
    }),
  ]);
}
