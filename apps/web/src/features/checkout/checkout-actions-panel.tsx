import {
  Clock,
  CreditCard,
  ExternalLink,
  Info,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { CheckoutResponseData, OrderPaymentResponseDataQr } from '@/api/generated/model';
import { Button } from '@/components/ui/button';
import { formatCurrency, formatDate, formatDateMinute, formatTime } from '@/lib/format';
import { buildEditOrderPath, buildReselectSeatsPath } from './checkout.navigation';
import { PaymentQrPanel } from './payment-qr-panel';
import { formatRemainingDuration, type ActiveDeadline, type CheckoutPhase } from './checkout.state';

type CheckoutActionsPanelProps = {
  checkout: CheckoutResponseData;
  phase: CheckoutPhase;
  /** Tickets destination when the order is paid and the user can open one. */
  ticketsPath?: string | null;
  activeDeadline: ActiveDeadline | null;
  remainingMs: number;
  isConfirming: boolean;
  isCancelling?: boolean;
  cancelRetryRemainingSec?: number;
  isMutating: boolean;
  isFetching: boolean;
  confirmLocked?: boolean;
  /** Latest payment link from confirm/continue; shown as a QR panel when it carries one. */
  paymentLink?: {
    qr: NonNullable<OrderPaymentResponseDataQr>;
    checkoutUrl: string;
    expiresAt: string;
  } | null;
  /** Server-clock ms until the payment link's effective expiry, for the QR panel countdown. */
  paymentLinkRemainingMs?: number;
  onConfirmOrContinue: () => void;
  onRequestCancel: () => void;
  onRefreshStatus: () => void;
};

export function CheckoutActionsPanel({
  checkout,
  phase,
  ticketsPath = null,
  activeDeadline,
  remainingMs,
  isConfirming,
  isCancelling = false,
  cancelRetryRemainingSec = 0,
  isMutating,
  isFetching,
  confirmLocked = false,
  paymentLink = null,
  paymentLinkRemainingMs = 0,
  onConfirmOrContinue,
  onRequestCancel,
  onRefreshStatus,
}: CheckoutActionsPanelProps) {
  const { t } = useTranslation('booking');
  // i18n-dynamic: deadline labels are marked in checkout.state.ts
  const deadlineLabel = activeDeadline && t(activeDeadline.label);
  const zeroTotalBlocked = phase === 'pending' && checkout.totalAmount <= 0;
  const policy = checkout.cancellationPolicy;
  const showCancellationPolicy = phase === 'pending' || phase === 'pending_payment_active';

  const cancelButton = (
    <Button
      type="button"
      variant="outline"
      className="w-full border-error/30 text-error hover:bg-destructive/15"
      disabled={isMutating || cancelRetryRemainingSec > 0}
      aria-busy={isCancelling || undefined}
      onClick={onRequestCancel}
    >
      {isCancelling ? (
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
      ) : (
        <Trash2 className="size-4" aria-hidden="true" />
      )}
      {isCancelling
        ? t('Cancelling…')
        : cancelRetryRemainingSec > 0
          ? t('Try cancelling again in {{seconds}}s', { seconds: cancelRetryRemainingSec })
          : t('Cancel order')}
    </Button>
  );

  return (
    <aside
      aria-labelledby="checkout-actions-heading"
      className="flex flex-col gap-5 rounded-2xl border border-white/10 bg-surface p-5 sm:p-6 lg:sticky lg:top-24"
    >
      <h2 id="checkout-actions-heading" className="text-base font-bold text-foreground">
        {t('Payment & actions')}
      </h2>

      {activeDeadline ? (
        <div
          role="timer"
          aria-label={`${deadlineLabel} ${formatRemainingDuration(remainingMs)}`}
          className="rounded-xl border border-primary/25 bg-panel/80 p-4"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="size-3.5 text-primary" aria-hidden="true" />
              {deadlineLabel}
            </span>
            <span className="tabular-nums">
              {t('Until {{time}}', { time: formatTime(activeDeadline.targetIso) })}
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-extrabold tracking-tight text-primary tabular-nums">
            {formatRemainingDuration(remainingMs)}
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-white/10 bg-panel/60 p-4 text-sm text-muted-foreground">
          {phase === 'paid' && (
            <p className="font-medium text-success">
              {t('Payment complete. Seats and concessions are confirmed.')}
            </p>
          )}
          {phase === 'expired' && (
            <p>
              {t('Reservation expired at {{time}}.', {
                time: `${formatDate(checkout.expiresAt)} ${formatTime(checkout.expiresAt)}`,
              })}
            </p>
          )}
          {phase === 'cancelled' && <p>{t('Reservation cancelled. Seats have been released.')}</p>}
        </div>
      )}

      <div className="flex items-baseline justify-between gap-2 border-y border-white/10 py-4">
        <span className="text-sm text-muted-foreground">
          {t('Total ({{currency}})', { currency: checkout.currency })}
        </span>
        <span className="text-xl font-extrabold text-foreground tabular-nums">
          {formatCurrency(checkout.totalAmount)}
        </span>
      </div>

      {showCancellationPolicy && (
        <section
          aria-label={t('Cancellation policy')}
          className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-panel/70 p-3.5 text-xs leading-5 text-soft-foreground"
        >
          <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="font-semibold text-foreground">{t('Cancellation policy')}</p>
            {policy.refundable &&
            policy.deadline &&
            policy.refundPercent !== null &&
            policy.refundAmount !== null ? (
              <p>
                <Trans
                  ns="booking"
                  i18nKey="Cancel before <strong>{{deadline}}</strong> (Vietnam time) for a {{percent}}% refund (<strong>{{amount}}</strong>)."
                  values={{
                    deadline: formatDateMinute(policy.deadline),
                    percent: policy.refundPercent,
                    amount: formatCurrency(policy.refundAmount),
                  }}
                  components={{ strong: <strong className="text-foreground" /> }}
                />
              </p>
            ) : (
              <p>
                {t(
                  'Tickets cannot be cancelled or refunded after payment (less than 24 hours before showtime).',
                )}
              </p>
            )}
          </div>
        </section>
      )}

      {phase === 'pending' && (
        <div className="flex flex-col gap-3">
          <Button
            type="button"
            size="lg"
            className="w-full normal-case tracking-normal"
            disabled={isMutating || zeroTotalBlocked || confirmLocked}
            aria-busy={isConfirming || undefined}
            onClick={onConfirmOrContinue}
          >
            {isConfirming ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <CreditCard className="size-4" aria-hidden="true" />
            )}
            {isConfirming
              ? t('Opening payment…')
              : confirmLocked
                ? isFetching
                  ? t('Reloading updated bill…')
                  : t('Reload bill to continue')
                : t('Confirm & pay')}
          </Button>

          {zeroTotalBlocked && (
            <p className="text-xs text-warning">
              {t('Orders with a 0 ₫ total cannot proceed to online payment yet.')}
            </p>
          )}

          {isMutating ? (
            <Button type="button" variant="secondary" className="w-full" disabled>
              <Pencil className="size-4" aria-hidden="true" />
              {t('Edit selection')}
            </Button>
          ) : (
            <Button asChild variant="secondary" className="w-full">
              <Link
                to={buildEditOrderPath(checkout)}
                state={{ orderId: checkout.orderId, version: checkout.version }}
              >
                <Pencil className="size-4" aria-hidden="true" />
                {t('Edit selection')}
              </Link>
            </Button>
          )}

          {cancelButton}

          <p className="text-xs leading-5 text-muted-foreground">
            {t(
              'Confirming locks your seats and concessions and lets you open the payment page for up to 5 minutes.',
            )}
          </p>
        </div>
      )}

      {phase === 'pending_payment_active' && (
        <div className="flex flex-col gap-3">
          {paymentLink && (
            <PaymentQrPanel
              qr={paymentLink.qr}
              checkoutUrl={paymentLink.checkoutUrl}
              remainingMs={paymentLinkRemainingMs}
            />
          )}
          {!paymentLink && (
            <Button
              type="button"
              size="lg"
              className="w-full normal-case tracking-normal"
              disabled={isMutating}
              aria-busy={isConfirming || undefined}
              onClick={onConfirmOrContinue}
            >
              {isConfirming ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <ExternalLink className="size-4" aria-hidden="true" />
              )}
              {isConfirming ? t('Opening payment…') : t('Continue to payment')}
            </Button>
          )}

          <Button
            type="button"
            variant="secondary"
            className="w-full"
            disabled={isFetching || isMutating}
            onClick={onRefreshStatus}
          >
            <RefreshCw
              className={isFetching ? 'size-4 animate-spin' : 'size-4'}
              aria-hidden="true"
            />
            {t('Refresh status')}
          </Button>

          {cancelButton}

          <p className="text-xs leading-5 text-muted-foreground">
            {t(
              'Seats and concessions are locked while payment is in progress. Continuing reuses your existing payment link without extending the deadline, or you can cancel the order to release your seats.',
            )}
          </p>
        </div>
      )}

      {phase === 'pending_payment_reconciling' && (
        <div className="flex flex-col gap-3">
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            disabled={isFetching}
            onClick={onRefreshStatus}
          >
            <RefreshCw
              className={isFetching ? 'size-4 animate-spin' : 'size-4'}
              aria-hidden="true"
            />
            {t('Check status now')}
          </Button>

          <p className="text-xs leading-5 text-muted-foreground">
            {t(
              'Checkout has closed. We are checking your payment until {{time}} and will not create a new payment link.',
              { time: formatTime(checkout.expiresAt) },
            )}
          </p>
        </div>
      )}

      {phase === 'paid' && (
        <div className="flex flex-col gap-3">
          {ticketsPath ? (
            <Button asChild className="w-full">
              <Link to={ticketsPath}>{t('View tickets')}</Link>
            </Button>
          ) : null}
          <Button asChild className="w-full" variant={ticketsPath ? 'secondary' : 'default'}>
            <Link to="/movies">{t('Browse movies')}</Link>
          </Button>
          <Button asChild variant="outline" className="w-full">
            <Link to="/">{t('Back to home')}</Link>
          </Button>
        </div>
      )}

      {(phase === 'expired' || phase === 'cancelled') && (
        <div className="flex flex-col gap-3">
          <Button asChild size="lg" className="w-full">
            <Link to={buildReselectSeatsPath(checkout.screening.showtimeId)}>
              {t('Choose seats again')}
            </Link>
          </Button>
          <Button asChild variant="outline" className="w-full">
            <Link to="/movies">{t('Browse movies')}</Link>
          </Button>
        </div>
      )}
    </aside>
  );
}
