import { useCallback, useMemo, useReducer, useRef, type ReactNode } from 'react';
import { Outlet, useParams } from 'react-router';
import { readBookingDraft, writeBookingDraft } from './booking.draft';
import { bookingReducer, type BookingAction } from './booking.state';
import { BookingContext } from './use-booking';

export function BookingProvider({
  showtimeId,
  children,
}: {
  showtimeId: string;
  children: ReactNode;
}) {
  const [state, reactDispatch] = useReducer(bookingReducer, showtimeId, readBookingDraft);
  const latest = useRef(state);

  // Persist before returning, not in an effect: the key must be stored before the request leaves.
  const dispatch = useCallback(
    (action: BookingAction) => {
      latest.current = bookingReducer(latest.current, action);
      writeBookingDraft(showtimeId, latest.current);
      reactDispatch(action);
    },
    [showtimeId],
  );

  const value = useMemo(() => ({ state, dispatch }), [state, dispatch]);
  return <BookingContext value={value}>{children}</BookingContext>;
}

/** Layout route shared by the seat and concession pages of one showtime. */
export function BookingLayout() {
  const { id = '' } = useParams();
  return (
    <BookingProvider key={id} showtimeId={id}>
      <Outlet />
    </BookingProvider>
  );
}
