import { act, fireEvent, screen } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { BookingLayout } from '@/features/booking/booking-context';
import { BOOKING_ACTIONS } from '@/features/booking/booking.state';
import { useBooking } from '@/features/booking/use-booking';
import { renderWithProviders } from '../../render';

const SHOWTIME_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SHOWTIME_B = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ORDER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SEAT_1 = '00000000-0000-4000-8000-000000000001';
const SEAT_2 = '00000000-0000-4000-8000-000000000002';

const storageKey = (showtimeId: string) => `booking-draft:${showtimeId}`;
const stored = (showtimeId: string) =>
  JSON.parse(sessionStorage.getItem(storageKey(showtimeId)) ?? 'null');

let storedOnReturn: unknown;

function Probe({ orderId }: { orderId?: string }) {
  const { state, dispatch } = useBooking({ orderId });
  const pick = () => {
    dispatch({ type: BOOKING_ACTIONS.seatsChanged, seatIds: [SEAT_2] });
    storedOnReturn = stored(SHOWTIME_A);
  };
  return (
    <>
      <p>seats: {state.seatIds?.join() ?? 'untouched'}</p>
      <button onClick={pick}>pick</button>
    </>
  );
}

const renderAt = (path: string) =>
  renderWithProviders(
    <Routes>
      <Route element={<BookingLayout />}>
        <Route path="/showtimes/:id/seats" element={<Probe />} />
        <Route path="/showtimes/:id/edit" element={<Probe orderId={ORDER_ID} />} />
      </Route>
    </Routes>,
    { path },
  );

const saveDraft = (extra = {}) =>
  sessionStorage.setItem(
    storageKey(SHOWTIME_A),
    JSON.stringify({ showtimeId: SHOWTIME_A, seatIds: [SEAT_1], savedAt: 1, ...extra }),
  );

beforeEach(() => {
  sessionStorage.clear();
  storedOnReturn = undefined;
});

describe('BookingLayout', () => {
  it('restores the draft and ignores a corrupt one', () => {
    saveDraft();
    const first = renderAt(`/showtimes/${SHOWTIME_A}/seats`);
    expect(screen.getByText(`seats: ${SEAT_1}`)).toBeInTheDocument();
    first.unmount();
    sessionStorage.setItem(storageKey(SHOWTIME_A), '{broken');
    renderAt(`/showtimes/${SHOWTIME_A}/seats`);
    expect(screen.getByText('seats: untouched')).toBeInTheDocument();
  });

  it('keeps a separate booking for each showtime', async () => {
    saveDraft();
    const { router } = renderAt(`/showtimes/${SHOWTIME_A}/seats`);
    await act(() => router.navigate(`/showtimes/${SHOWTIME_B}/seats`));
    expect(screen.getByText('seats: untouched')).toBeInTheDocument();
    fireEvent.click(screen.getByText('pick'));
    expect(stored(SHOWTIME_B).seatIds).toEqual([SEAT_2]);
    expect(stored(SHOWTIME_A).seatIds).toEqual([SEAT_1]);
  });

  it('stores a change before dispatch returns', () => {
    renderAt(`/showtimes/${SHOWTIME_A}/seats`);
    fireEvent.click(screen.getByText('pick'));
    expect(storedOnReturn).toMatchObject({ seatIds: [SEAT_2] });
  });

  it('replaces the booking of another flow only on the first change', () => {
    saveDraft({ contact: { name: 'An', email: 'an@example.com' } });
    renderAt(`/showtimes/${SHOWTIME_A}/edit`);
    expect(screen.getByText('seats: untouched')).toBeInTheDocument();
    expect(stored(SHOWTIME_A).seatIds).toEqual([SEAT_1]);
    fireEvent.click(screen.getByText('pick'));
    expect(stored(SHOWTIME_A)).toMatchObject({ orderId: ORDER_ID, seatIds: [SEAT_2] });
    expect(stored(SHOWTIME_A)).not.toHaveProperty('contact');
  });
});
