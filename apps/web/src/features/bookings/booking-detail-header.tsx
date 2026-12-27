import type { BookingDetail } from '@repo/contracts';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDateTime } from '@/lib/format';
import { getOrderStatusBadge } from './booking.helpers';

/** Status, movie and total of one booking, shared by customer history and guest lookup. */
export function BookingDetailHeader({
  booking,
  heading: Heading,
}: {
  booking: Pick<
    BookingDetail,
    'status' | 'bookingCode' | 'screening' | 'createdAt' | 'paidAt' | 'currency' | 'totalAmount'
  >;
  heading: 'h1' | 'h2';
}) {
  const { t } = useTranslation('account');
  const status = getOrderStatusBadge(booking.status);
  return (
    <header className="rounded-2xl border border-white/10 bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                'inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold',
                status.className,
              )}
            >
              {/* i18n-dynamic */}
              {t(status.label)}
            </span>
            <span className="rounded-md border border-white/10 bg-panel px-2.5 py-0.5 font-mono text-xs font-semibold text-foreground">
              {booking.bookingCode}
            </span>
          </div>
          <Heading className="text-2xl font-extrabold tracking-tight break-words text-foreground sm:text-3xl">
            {booking.screening.movieTitle}
          </Heading>
          <p className="text-xs text-muted-foreground">
            {booking.paidAt
              ? t('Placed {{placedAt}}, paid {{paidAt}}', {
                  placedAt: formatDateTime(booking.createdAt),
                  paidAt: formatDateTime(booking.paidAt),
                })
              : t('Placed {{placedAt}}', { placedAt: formatDateTime(booking.createdAt) })}
          </p>
        </div>

        <div className="text-left sm:text-right">
          <p className="text-xs text-muted-foreground">
            {t('Total ({{currency}})', { currency: booking.currency })}
          </p>
          <p className="text-2xl font-extrabold text-primary tabular-nums">
            {formatCurrency(booking.totalAmount)}
          </p>
        </div>
      </div>
    </header>
  );
}
