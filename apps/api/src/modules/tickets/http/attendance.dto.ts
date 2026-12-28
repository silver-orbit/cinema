import { pageQuerySchema } from '@/common/requests';
import { paginatedResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { PaginatedResponse } from '@repo/contracts';
import {
  ATTENDANCE_STATUSES,
  attendanceStatus,
  type Attendee,
} from '../services/attendance.policy';
import type { AttendancePage } from '../services/attendance.service';

export const listAttendanceQuerySchema = pageQuerySchema.extend({
  status: z.enum(ATTENDANCE_STATUSES).optional(),
  q: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine((value) => !value.includes('\0'), 'Must not contain a NUL character')
    .optional()
    .describe('Part of the customer name or seat label; letter case and accents are ignored.'),
});
export type ListAttendanceQuery = z.infer<typeof listAttendanceQuerySchema>;

export const attendeeDtoSchema = z
  .object({
    ticketId: z.uuid(),
    seatLabel: z.string(),
    seatTypeCode: z.string(),
    customerName: z.string(),
    bookingCodeSuffix: z.string().length(4).describe('Last 4 characters; never the full code.'),
    status: z.enum(ATTENDANCE_STATUSES),
    checkedInAt: z.iso.datetime().nullable(),
  })
  .openapi('AttendeeDto');
export type AttendeeDto = z.infer<typeof attendeeDtoSchema>;

export const attendanceSummaryDtoSchema = z
  .object({ totalTickets: z.int(), checkedIn: z.int(), notCheckedIn: z.int() })
  .openapi('AttendanceSummaryDto');

/** The only paginated list with totals beside `meta`. */
export const attendancePageResponseSchema = z
  .object({
    ...paginatedResponseSchema(attendeeDtoSchema, 'AttendeePage').shape,
    summary: attendanceSummaryDtoSchema.describe('Whole screening; filters do not change it.'),
  })
  .openapi('AttendancePageResponse');
export type AttendancePageResponse = z.infer<typeof attendancePageResponseSchema>;

function toAttendeeDto(attendee: Attendee): AttendeeDto {
  return {
    ticketId: attendee.ticketId,
    seatLabel: attendee.seatLabel,
    seatTypeCode: attendee.seatTypeCode,
    customerName: attendee.customerName,
    bookingCodeSuffix: attendee.bookingCode.slice(-4),
    status: attendanceStatus(attendee),
    checkedInAt: attendee.checkedInAt?.toISOString() ?? null,
  };
}

export function toAttendancePageResponse(page: AttendancePage): AttendancePageResponse {
  const { summary, items, ...rest } = page;
  return { ...PaginatedResponse.of({ ...rest, items: items.map(toAttendeeDto) }), summary };
}
