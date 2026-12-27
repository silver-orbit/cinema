import type { BookingSummary } from '@repo/contracts';
import { CalendarDaysIcon, ChevronRightIcon, ClockIcon, MapPinIcon } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatDateTime, formatTime } from '@/lib/format';
import { getOrderStatusBadge } from './booking.helpers';

/** One booking in a list, shared by customer history and guest lookup. Never shows tickets or QR. */
export function BookingSummaryCard({
  booking,
  to,
  fromPage,
  heading: Heading = 'h2',
  openLabel,
}: {
  booking: BookingSummary;
  to: string;
  fromPage: number;
  heading?: 'h2' | 'h3';
  /** Link text while the order can still be paid. */
  openLabel?: string;
}) {
  const { t } = useTranslation(['booking', 'common']);
  const statusBadge = getOrderStatusBadge(booking.status);
  const resolvedOpenLabel = openLabel ?? t('View booking details');

  return (
    <article className="rounded-2xl border border-white/10 bg-surface transition-colors hover:border-primary/40">
      <Link
        to={to}
        state={{ fromPage }}
        className="group block p-5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <Heading className="text-lg font-extrabold tracking-tight break-words text-foreground transition-colors group-hover:text-primary sm:text-xl">
              {booking.screening.movieTitle}
            </Heading>
            <p className="text-xs text-muted-foreground">
              <Trans
                ns="booking"
                i18nKey="Booking code: <code>{{code}}</code>, placed {{createdAt}}"
                values={{
                  code: booking.bookingCode,
                  createdAt: formatDateTime(booking.createdAt),
                }}
                components={{
                  code: <span className="font-mono font-semibold text-foreground" />,
                }}
              />
            </p>
          </div>

          <span
            className={cn(
              'inline-flex shrink-0 items-center rounded-md border px-2.5 py-1 text-xs font-semibold',
              statusBadge.className,
            )}
          >
            {statusBadge.label}
          </span>
        </div>

        <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
          <div className="flex items-start gap-2">
            <MapPinIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">{t('Cinema & room')}</dt>
              <dd className="font-semibold break-words text-foreground">
                {booking.screening.cinemaName}, {booking.screening.roomName}
              </dd>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <CalendarDaysIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">{t('Showtime')}</dt>
              <dd className="flex flex-wrap items-center gap-x-2 font-semibold text-foreground">
                <span>{formatDate(booking.screening.startAt)}</span>
                <span className="inline-flex items-center gap-1 text-primary tabular-nums">
                  <ClockIcon className="size-3.5" aria-hidden="true" />
                  {formatTime(booking.screening.startAt)}
                </span>
              </dd>
            </div>
          </div>

          <div className="flex items-start gap-2 sm:justify-end">
            <div className="sm:text-right">
              <dt className="text-xs text-muted-foreground">
                {t('Total ({{currency}})', { currency: booking.currency })}
              </dt>
              <dd className="text-base font-extrabold text-primary tabular-nums">
                {formatCurrency(booking.totalAmount)}
              </dd>
            </div>
          </div>
        </dl>

        <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3.5 text-xs font-semibold text-primary">
          <span>
            {booking.status === 'paid'
              ? t('View booking & electronic tickets')
              : booking.status === 'pending' || booking.status === 'pending_payment'
                ? resolvedOpenLabel
                : t('View booking details')}
          </span>
          <ChevronRightIcon
            className="size-4 transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </div>
      </Link>
    </article>
  );
}
