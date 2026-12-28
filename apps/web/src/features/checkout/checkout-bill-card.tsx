import { CalendarDays, Clock, Film, MapPin, Popcorn, Ticket } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CheckoutResponseData } from '@/api/generated/model';
import { seatTypeLabel } from '@/features/booking/seat-type-label';
import { formatCurrency, formatDate, formatTime } from '@/lib/format';
import { splitCheckoutItems } from './checkout.state';

type CheckoutBillCardProps = {
  checkout: Pick<CheckoutResponseData, 'screening' | 'currency' | 'items' | 'totalAmount'>;
};

export function CheckoutBillCard({ checkout }: CheckoutBillCardProps) {
  const { t } = useTranslation('booking');
  const { seats, concessions, seatsSubtotal, concessionsSubtotal, totalConcessionPortions } =
    splitCheckoutItems(checkout.items);

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-labelledby="screening-details-heading"
        className="rounded-2xl border border-white/10 bg-surface p-5 sm:p-6"
      >
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          <Film className="size-4 text-primary" aria-hidden="true" />
          <h2 id="screening-details-heading">{t('Screening details')}</h2>
        </div>

        <h3 className="mt-3 text-xl font-extrabold tracking-tight text-foreground sm:text-2xl">
          {checkout.screening.movieTitle}
        </h3>

        <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
          <div className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-panel/70 p-3.5">
            <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">{t('Cinema')}</dt>
              <dd className="mt-0.5 font-semibold break-words text-foreground">
                {checkout.screening.cinemaName}
              </dd>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-panel/70 p-3.5">
            <Ticket className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">{t('Room')}</dt>
              <dd className="mt-0.5 font-semibold break-words text-foreground">
                {checkout.screening.roomName}
              </dd>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-panel/70 p-3.5">
            <CalendarDays className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">{t('Showtime')}</dt>
              <dd className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold text-foreground">
                <span>{formatDate(checkout.screening.startAt)}</span>
                <span className="inline-flex items-center gap-1 text-primary tabular-nums">
                  <Clock className="size-3.5" aria-hidden="true" />
                  {formatTime(checkout.screening.startAt)}
                </span>
              </dd>
            </div>
          </div>
        </dl>
      </section>

      <section
        aria-labelledby="bill-breakdown-heading"
        className="rounded-2xl border border-white/10 bg-surface p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="bill-breakdown-heading" className="text-lg font-bold text-foreground">
            {t('Bill breakdown')}
          </h2>
          <span className="rounded-md border border-white/10 bg-panel px-2.5 py-1 text-xs font-semibold text-muted-foreground">
            {t('Currency: {{currency}}', { currency: checkout.currency })}
          </span>
        </div>

        <div className="mt-5 flex flex-col gap-6">
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-soft-foreground">
                <Ticket className="size-4 text-primary" aria-hidden="true" />
                {t('Seats ({{total}})', { total: seats.length })}
              </h3>
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                {t('Subtotal: {{amount}}', { amount: formatCurrency(seatsSubtotal) })}
              </span>
            </div>

            <div className="overflow-hidden rounded-xl border border-white/10 bg-panel/60">
              <div
                aria-hidden="true"
                className="hidden grid-cols-[minmax(0,1fr)_56px_116px_116px] gap-3 border-b border-white/10 px-4 py-2.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase sm:grid"
              >
                <span>{t('Seat')}</span>
                <span className="text-right">{t('Qty')}</span>
                <span className="text-right">{t('Unit price')}</span>
                <span className="text-right">{t('Line total')}</span>
              </div>
              <ul className="divide-y divide-white/10" aria-label={t('Seat line items')}>
                {seats.map((seat) => (
                  <li
                    key={seat.seatId}
                    className="grid grid-cols-1 gap-1.5 px-4 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_56px_116px_116px] sm:items-center sm:gap-3"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="font-bold text-foreground">
                        {t('Seat {{seat}}', { seat: seat.label })}
                      </span>
                      <span className="rounded bg-white/10 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-soft-foreground uppercase">
                        {seatTypeLabel(seat.seatTypeCode)}
                      </span>
                      {seat.maxOccupancy > 1 && (
                        <span className="text-xs text-muted-foreground">
                          {t('For {{guests}}', { guests: seat.maxOccupancy })}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-xs text-muted-foreground sm:contents sm:text-sm">
                      <span className="tabular-nums sm:text-right">
                        <span className="sm:hidden">{t('Qty')} </span>
                        {seat.quantity}
                      </span>
                      <span className="tabular-nums sm:text-right">
                        <span className="sm:hidden">{t('Unit')} </span>
                        {formatCurrency(seat.unitAmount)}
                      </span>
                      <span className="font-semibold text-foreground tabular-nums sm:text-right">
                        {formatCurrency(seat.lineAmount)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-soft-foreground">
                <Popcorn className="size-4 text-primary" aria-hidden="true" />
                {t('Concessions ({{total}})', { total: totalConcessionPortions })}
              </h3>
              {concessions.length > 0 && (
                <span className="text-xs font-medium text-muted-foreground tabular-nums">
                  {t('Subtotal: {{amount}}', { amount: formatCurrency(concessionsSubtotal) })}
                </span>
              )}
            </div>

            {concessions.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/10 bg-panel/40 px-4 py-3.5 text-sm text-muted-foreground">
                {t('No concessions added to this order.')}
              </p>
            ) : (
              <div className="overflow-hidden rounded-xl border border-white/10 bg-panel/60">
                <div
                  aria-hidden="true"
                  className="hidden grid-cols-[minmax(0,1fr)_56px_116px_116px] gap-3 border-b border-white/10 px-4 py-2.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase sm:grid"
                >
                  <span>{t('Item')}</span>
                  <span className="text-right">{t('Qty')}</span>
                  <span className="text-right">{t('Unit price')}</span>
                  <span className="text-right">{t('Line total')}</span>
                </div>
                <ul className="divide-y divide-white/10" aria-label={t('Concession line items')}>
                  {concessions.map((item) => (
                    <li
                      key={item.concessionId}
                      className="grid grid-cols-1 gap-1.5 px-4 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_56px_116px_116px] sm:items-center sm:gap-3"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="font-semibold break-words text-foreground">
                          {item.label}
                        </span>
                        {item.unitAmount === 0 && (
                          <span className="rounded bg-success/15 px-2 py-0.5 text-[11px] font-semibold text-success">
                            {t('Free')}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between text-xs text-muted-foreground sm:contents sm:text-sm">
                        <span className="tabular-nums sm:text-right">
                          <span className="sm:hidden">{t('Qty')} </span>
                          {item.quantity}
                        </span>
                        <span className="tabular-nums sm:text-right">
                          <span className="sm:hidden">{t('Unit')} </span>
                          {formatCurrency(item.unitAmount)}
                        </span>
                        <span className="font-semibold text-foreground tabular-nums sm:text-right">
                          {formatCurrency(item.lineAmount)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-baseline justify-between gap-2 border-t border-white/10 pt-5">
          <div>
            <p className="text-sm font-semibold text-soft-foreground">{t('Total amount')}</p>
            <p className="text-xs text-muted-foreground">
              {t('Snapshot saved when your bill was created')}
            </p>
          </div>
          <p className="text-2xl font-extrabold text-primary tabular-nums sm:text-3xl">
            {formatCurrency(checkout.totalAmount)}
          </p>
        </div>
      </section>
    </div>
  );
}
