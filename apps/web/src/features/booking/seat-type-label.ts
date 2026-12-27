import { i18n, tKey } from '@/i18n';

const SEAT_TYPE_LABELS: Record<string, string | undefined> = {
  STANDARD: tKey('STANDARD', 'booking'),
  VIP: tKey('VIP', 'booking'),
  COUPLE: tKey('COUPLE', 'booking'),
};

/** Seat type name for display; types added by an admin show their code. */
export function seatTypeLabel(code: string): string {
  return i18n.t(SEAT_TYPE_LABELS[code] ?? code, { ns: 'booking' });
}
