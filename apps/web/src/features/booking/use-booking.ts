import { createContext, use } from 'react';
import {
  BOOKING_ACTIONS,
  EMPTY_BOOKING,
  type BookingAction,
  type BookingFlow,
  type BookingState,
} from './booking.state';

export type BookingContextValue = {
  state: BookingState;
  dispatch: (action: BookingAction) => void;
};

export const BookingContext = createContext<BookingContextValue | null>(null);

export function useBookingContext(): BookingContextValue {
  const context = use(BookingContext);
  if (!context) throw new Error('useBookingContext must be used inside BookingLayout');
  return context;
}

/**
 * The booking of one flow. Another flow's booking reads as empty and is only
 * replaced on the first dispatch, so just visiting a page never discards it.
 */
export function useBooking(flow: BookingFlow): BookingContextValue {
  const { state, dispatch } = useBookingContext();
  if (state.orderId === flow.orderId) return { state, dispatch };
  return {
    state: EMPTY_BOOKING,
    dispatch: (action) => {
      dispatch({ type: BOOKING_ACTIONS.flowEntered, ...flow });
      dispatch(action);
    },
  };
}
