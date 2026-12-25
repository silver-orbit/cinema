import { foldText } from '@/common/search-text';

export const ATTENDANCE_STATUSES = ['checked_in', 'not_checked_in'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

/** One ticket of a screening. A couple seat is one ticket, so one row. */
export type Attendee = {
  ticketId: string;
  seatLabel: string;
  seatTypeCode: string;
  customerName: string;
  bookingCode: string;
  checkedInAt: Date | null;
};
export type AttendanceFilter = { status?: AttendanceStatus; q?: string };

export function attendanceStatus({ checkedInAt }: Pick<Attendee, 'checkedInAt'>): AttendanceStatus {
  return checkedInAt ? 'checked_in' : 'not_checked_in';
}

/** Counts the whole screening, whatever is filtered or searched. */
export function summarizeAttendance(attendees: readonly Attendee[]) {
  const checkedIn = attendees.filter((attendee) => attendee.checkedInAt).length;
  return {
    totalTickets: attendees.length,
    checkedIn,
    notCheckedIn: attendees.length - checkedIn,
  };
}

export function filterAttendees(attendees: readonly Attendee[], { status, q }: AttendanceFilter) {
  const text = q && foldText(q);
  return attendees.filter(
    (attendee) =>
      (!status || attendanceStatus(attendee) === status) &&
      (!text ||
        foldText(attendee.customerName).includes(text) ||
        foldText(attendee.seatLabel).includes(text)),
  );
}

function seatPosition(label: string) {
  const [, row = label, column = '0'] = /^([A-Z]+)(\d+)$/.exec(label) ?? [];
  return { row, column: Number(column) };
}

/** Seat map order: A2 before A10, and row Z before row AA. */
export function compareSeats(left: string, right: string): number {
  const a = seatPosition(left);
  const b = seatPosition(right);
  if (a.row !== b.row) return a.row.length - b.row.length || (a.row < b.row ? -1 : 1);
  return a.column - b.column;
}
