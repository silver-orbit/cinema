import type { TFunction } from 'i18next';

/** `unnamed` counts lost seats that are missing from the seat map, so they have no code. */
export type UnavailableSeats = { codes: string[]; unnamed: number };

export function unavailableSeatsMessage(
  t: TFunction<'booking'>,
  { codes, unnamed }: UnavailableSeats,
): string {
  const seats = codes.join(', ');
  if (codes.length === 0) return t('{{count}} seat is no longer available.', { count: unnamed });
  if (unnamed === 0) {
    return t('Seat {{seats}} is no longer available.', { seats, count: codes.length });
  }
  return t('{{seats}} and {{count}} more seat are no longer available.', { seats, count: unnamed });
}

export function removedSeatsMessage(
  t: TFunction<'booking'>,
  { codes, unnamed }: UnavailableSeats,
): string {
  const seats = codes.join(', ');
  if (codes.length === 0) {
    return t('{{count}} seat is no longer available and was removed from your selection.', {
      count: unnamed,
    });
  }
  if (unnamed === 0) {
    return t('Seat {{seats}} is no longer available and was removed from your selection.', {
      seats,
      count: codes.length,
    });
  }
  return t(
    '{{seats}} and {{count}} more seat are no longer available and were removed from your selection.',
    { seats, count: unnamed },
  );
}
