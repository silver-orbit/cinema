import { useQuery } from '@tanstack/react-query';
import {
  fetchShowtimeAttendance,
  type AttendanceQuery,
  type AttendanceResponse,
} from '@/features/staff/attendance/attendance.fixture';

/**
 * TODO(#277): swap to Orval GET /admin/showtimes/{id}/attendance hook once #277 merges to OpenAPI.
 * Previous data is kept only while paging/filtering the same showtime — switching showtime must
 * render the skeleton, never the previous screening's rows or totals.
 */
export function useShowtimeAttendance(showtimeId: string, query: AttendanceQuery, enabled = true) {
  return useQuery<AttendanceResponse>({
    queryKey: ['staff', 'attendance', showtimeId, query],
    enabled,
    queryFn: ({ signal }) => fetchShowtimeAttendance(showtimeId, query, signal),
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey[2] === showtimeId ? prev : undefined,
  });
}
