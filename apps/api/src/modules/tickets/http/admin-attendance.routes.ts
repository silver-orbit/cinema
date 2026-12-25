import { defineRoutes, route } from '@/common/http';
import { noStore } from '@/common/middlewares';
import { lowercaseIdParamsSchema } from '@/common/requests';
import type { AdminAttendanceController } from './admin-attendance.controller';
import { attendancePageResponseSchema, listAttendanceQuerySchema } from './attendance.dto';

export function adminAttendanceRoutes(controller: AdminAttendanceController) {
  return defineRoutes('/admin/showtimes', 'Tickets', [
    route({
      method: 'get',
      path: '/:id/attendance',
      operationId: 'listShowtimeAttendance',
      summary: 'List who is in and who is not for a screening',
      description:
        'One row per ticket, in seat order (A2 before A10); a couple seat is one row. Tickets of cancelled orders are left out. ' +
        'summary counts the whole screening and does not change with status or q; meta counts the filtered rows. ' +
        'Never returns emails, ticket codes or full booking codes. A screening of another cinema returns the same 404 as an unknown one.',
      access: 'tickets:check-in',
      before: [noStore],
      request: { params: lowercaseIdParamsSchema, query: listAttendanceQuerySchema },
      response: attendancePageResponseSchema,
      errors: [404],
      handler: ({ params, query, auth }) => controller.list(params.id, query, auth),
    }),
  ]);
}
