import { useListShowtimeAttendance } from '@/api/generated/endpoints/tickets/tickets';
import type { ListShowtimeAttendanceParams } from '@/api/generated/model';

export const ATTENDANCE_PAGE_SIZE = 20;

/**
 * Previous data is kept only while paging/filtering the same showtime — switching showtime must
 * render the skeleton, never the previous screening's rows or totals.
 */
export function useShowtimeAttendance(
  showtimeId: string,
  query: ListShowtimeAttendanceParams,
  enabled = true,
) {
  const trimmedQ = query.q?.trim();
  const params: ListShowtimeAttendanceParams = {
    page: query.page,
    limit: query.limit ?? ATTENDANCE_PAGE_SIZE,
    ...(query.status ? { status: query.status } : {}),
    ...(trimmedQ ? { q: trimmedQ } : {}),
  };
  const expectedKey = `/admin/showtimes/${showtimeId}/attendance`;
  return useListShowtimeAttendance(showtimeId, params, {
    query: {
      enabled: enabled && Boolean(showtimeId),
      placeholderData: (prev, prevQuery) =>
        prevQuery?.queryKey[0] === expectedKey ? prev : undefined,
    },
  });
}
