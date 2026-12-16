import type { MovieVersion } from '@/modules/movies';
import type { SeatType } from '@/modules/cinemas';
import type { Showtime } from '@/modules/showtimes';
import type { PriceListDetail } from '../model/price-lists.model';

type Screening = Pick<Showtime, 'cinemaId' | 'showDate'> &
  Pick<MovieVersion, 'dimension' | 'experience'>;

/** The database guarantees at most one effective list per scope. */
export function calculateSeatPrice(
  screening: Screening,
  seat: Pick<SeatType, 'code' | 'maxOccupancy'>,
  lists: readonly PriceListDetail[],
) {
  const { cinemaId, showDate, dimension, experience } = screening;
  const effective = lists.filter(
    (list) =>
      list.active &&
      list.validFrom <= showDate &&
      (list.validTo === null || showDate <= list.validTo),
  );
  const local = effective.find((list) => list.cinemaId === cinemaId);
  const chain = effective.find((list) => list.cinemaId === null);

  function amount(select: (list: PriceListDetail) => { amount: number } | undefined) {
    return (local && select(local)?.amount) ?? (chain && select(chain)?.amount);
  }

  const base = amount((list) => list.seatPrices.find((row) => row.seatTypeCode === seat.code));
  if (base === undefined) return null;

  // showDate already represents the business day. Read its weekday without a local timezone shift.
  const weekday = new Date(showDate).getUTCDay() || 7;
  const dimensionFee =
    amount((list) => list.dimensionSurcharges.find((row) => row.dimension === dimension)) ?? 0;
  const experienceFee =
    amount((list) => list.experienceSurcharges.find((row) => row.experience === experience)) ?? 0;
  const weekdayFee =
    amount((list) => list.weekdaySurcharges.find((row) => row.weekday === weekday)) ?? 0;
  const dimensionAmount = dimensionFee * seat.maxOccupancy;
  const experienceAmount = experienceFee * seat.maxOccupancy;
  return {
    base,
    dimensionAmount,
    experienceAmount,
    weekdayAmount: weekdayFee,
    total: base + dimensionAmount + experienceAmount + weekdayFee,
  };
}
