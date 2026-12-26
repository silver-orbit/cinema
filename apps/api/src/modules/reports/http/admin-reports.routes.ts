import { defineRoutes, route } from '@/common/http';
import { noStore } from '@/common/middlewares';
import type { AdminReportsController } from './admin-reports.controller';
import { reportOverviewResponseSchema, reportQuerySchema } from './reports.dto';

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
  ]);
}
