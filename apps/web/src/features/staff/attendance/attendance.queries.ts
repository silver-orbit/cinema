import { useQuery } from '@tanstack/react-query';
import {
  fetchShowtimeAttendance,
  type AttendanceQuery,
} from '@/features/staff/attendance/attendance.fixture';

/**
 * Fixture-backed until #214 ships the real endpoint. Previous data is kept only
 * while paging/filtering the same showtime — switching showtime must render the
 * skeleton, never the previous screening's rows or totals.
 */
export function useShowtimeAttendance(showtimeId: string, query: AttendanceQuery, enabled = true) {
  return useQuery({
    queryKey: ['staff', 'attendance', showtimeId, query],
    enabled,
    queryFn: () => fetchShowtimeAttendance(showtimeId, query),
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey[2] === showtimeId ? prev : undefined,
  });
}
