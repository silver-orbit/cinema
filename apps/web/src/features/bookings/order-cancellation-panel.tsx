import type { BankAccount, CancellationBlock } from '@repo/contracts';
import { AlertTriangleIcon, BanIcon, CheckCircle2Icon, InfoIcon, XCircleIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { useRequestOrderRefund } from '@/api/generated/endpoints/refunds/refunds';
import {
  ErrorCode,
  type BookingDetailResponseDataCancellation,
  type BookingDetailResponseDataStatus,
  type RefundResponseData,
} from '@/api/generated/model';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { tKey } from '@/i18n';
import { formatCurrency, formatDate, formatTime } from '@/lib/format';
import { BankAccountForm } from './bank-account-form';
import { getBankName } from './booking.helpers';

const CANCELLATION_BLOCK_MESSAGES: Record<CancellationBlock, string> = {
  not_paid: tKey('Only paid bookings can be cancelled for a refund.', 'account'),
  deadline_passed: tKey(
    'The cancellation deadline has passed. Bookings can only be cancelled at least 24 hours before showtime.',
    'account',
  ),
  concessions_collected: tKey(
    'This booking cannot be cancelled because concessions have already been collected.',
    'account',
  ),
  ticket_checked_in: tKey(
    'This booking cannot be cancelled because at least one ticket has already been checked in.',
    'account',
  ),
  amount_too_small: tKey(
    'This booking cannot be cancelled because the calculated refund amount is 0 VND.',
    'account',
  ),
};

const RELOAD_ERROR_CODES = new Set<string>([
  ErrorCode.ORDERCANCELLATION_CLOSED,
  ErrorCode.ORDERALREADY_USED,
  ErrorCode.ORDERVERSION_CONFLICT,
  ErrorCode.ORDERINVALID_STATUS,
]);

function formatDateTime(iso: string): string {
  return `${formatDate(iso)} · ${formatTime(iso)}`;
}

export type OrderCancellationPanelProps = {
  orderId: string;
  orderStatus: BookingDetailResponseDataStatus;
  version: number;
  cancellation: BookingDetailResponseDataCancellation;
  /** Act on the verified guest lookup even while a customer is signed in in this browser. */
  asGuest?: boolean;
  /** Called after cancellation succeeds or on 409/422 state drift so the order reloads and old QRs clear. */
  onOrderUpdated: () => Promise<unknown> | void;
  /** Called when a guest lookup session expires (401) during cancellation. */
  onSessionExpired?: () => void;
};

/**
 * Shared paid-order cancellation & refund request flow for Customer and Guest (#283).
 * Never computes deadlines or refund amounts client-side — displays only server values.
 */
export function OrderCancellationPanel({
  orderId,
  orderStatus,
  version,
  cancellation,
  asGuest = false,
  onOrderUpdated,
  onSessionExpired,
}: OrderCancellationPanelProps) {
  const { t } = useTranslation(['account', 'common']);
  const [formOpen, setFormOpen] = useState(false);
  const [submittedRefund, setSubmittedRefund] = useState<RefundResponseData | null>(null);
  const [reloadNotice, setReloadNotice] = useState<string | null>(null);
  const submittingRef = useRef(false);

  const cancelMutation = useRequestOrderRefund({
    mutation: {
      onSuccess: async () => {
        await onOrderUpdated();
      },
    },
    request: { anonymous: asGuest },
  });

  // After a successful cancellation, keep showing the server-returned refund confirmation.
  if (submittedRefund) {
    return (
      <section
        aria-labelledby="order-cancellation-heading"
        className="rounded-2xl border border-white/10 bg-surface p-5 sm:p-6"
      >
        <h2
          id="order-cancellation-heading"
          className="flex items-center gap-2 text-base font-bold text-foreground"
        >
          <CheckCircle2Icon className="size-4 text-primary" aria-hidden="true" />
          {t('Booking cancelled')}
        </h2>
        <Alert variant="info" className="mt-3">
          <CheckCircle2Icon className="size-4 text-primary" aria-hidden="true" />
          <AlertTitle>{t('Refund request submitted')}</AlertTitle>
          <AlertDescription className="space-y-1.5">
            <p>
              <Trans
                ns="account"
                i18nKey="Your seats have been released and your tickets have been voided. Refund amount: <amount>{{amount}}</amount> ({{percent}}% of payment)."
                values={{
                  amount: formatCurrency(submittedRefund.amount),
                  percent: submittedRefund.percent,
                }}
                components={{ amount: <strong className="font-semibold text-foreground" /> }}
              />
            </p>
            {submittedRefund.account ? (
              <p>
                {t('Receiving account:')}{' '}
                <strong className="font-medium text-foreground">
                  {getBankName(submittedRefund.account.bankBin)} ·{' '}
                  <span className="font-mono">{submittedRefund.account.accountNumberMasked}</span> ·{' '}
                  {submittedRefund.account.accountName}
                </strong>
              </p>
            ) : null}
          </AlertDescription>
        </Alert>
      </section>
    );
  }

  // Hide the panel for non-paid orders unless the server explicitly sends a non-`not_paid` reason
  // or allows cancellation (or a reload notice is currently displayed).
  if (!cancellation.allowed && orderStatus !== 'paid' && !reloadNotice) {
    if (!cancellation.reason || cancellation.reason === 'not_paid') {
      return null;
    }
  }

  const handleSubmit = async (account: BankAccount) => {
    if (submittingRef.current || cancelMutation.isPending) return;
    submittingRef.current = true;
    setReloadNotice(null);
    try {
      const response = await cancelMutation.mutateAsync({
        id: orderId,
        data: {
          version,
          account: {
            bankBin: account.bankBin,
            accountNumber: account.accountNumber,
            accountName: account.accountName,
          },
        },
      });
      setFormOpen(false);
      setSubmittedRefund(response.data);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setFormOpen(false);
        onSessionExpired?.();
        return;
      }
      if (error instanceof ApiError && RELOAD_ERROR_CODES.has(error.code)) {
        setFormOpen(false);
        setReloadNotice(getErrorMessage(error));
        await onOrderUpdated();
      }
    } finally {
      submittingRef.current = false;
    }
  };

  return (
    <section
      aria-labelledby="order-cancellation-heading"
      className="space-y-4 rounded-2xl border border-white/10 bg-surface p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="order-cancellation-heading"
          className="flex items-center gap-2 text-base font-bold text-foreground"
        >
          <XCircleIcon className="size-4 text-primary" aria-hidden="true" />
          {t('Cancellation & refund')}
        </h2>
      </div>

      {reloadNotice ? (
        <Alert variant="warning">
          <AlertTriangleIcon className="size-4" aria-hidden="true" />
          <AlertTitle>{t('Unable to cancel booking')}</AlertTitle>
          <AlertDescription>{reloadNotice}</AlertDescription>
        </Alert>
      ) : null}

      {cancellation.allowed ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-white/10 bg-background/40 p-4 text-sm">
            <p className="text-foreground">
              {cancellation.deadline ? (
                <Trans
                  ns="account"
                  i18nKey="You can cancel this entire booking until <deadline>{{deadline}}</deadline>."
                  values={{ deadline: formatDateTime(cancellation.deadline) }}
                  components={{ deadline: <strong className="font-semibold" /> }}
                />
              ) : (
                t('You can cancel this entire booking.')
              )}
            </p>
            {cancellation.refundAmount !== null && cancellation.refundPercent !== null ? (
              <p className="mt-1 text-muted-foreground">
                <Trans
                  ns="account"
                  i18nKey="Estimated refund: <amount>{{amount}}</amount> ({{percent}}% of payment). Individual seats cannot be cancelled separately."
                  values={{
                    amount: formatCurrency(cancellation.refundAmount),
                    percent: cancellation.refundPercent,
                  }}
                  components={{ amount: <strong className="font-semibold text-foreground" /> }}
                />
              </p>
            ) : null}
          </div>

          {!formOpen ? (
            <div>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  cancelMutation.reset();
                  setReloadNotice(null);
                  setFormOpen(true);
                }}
              >
                {t('Cancel booking & request refund')}
              </Button>
            </div>
          ) : (
            <BankAccountForm
              idPrefix={`cancel-${orderId}`}
              refundAmount={cancellation.refundAmount ?? undefined}
              submitLabel={t('Confirm and cancel booking')}
              isSubmitting={cancelMutation.isPending}
              serverError={cancelMutation.error}
              onSubmit={handleSubmit}
              onCancel={() => {
                cancelMutation.reset();
                setFormOpen(false);
              }}
            />
          )}
        </div>
      ) : (
        <Alert variant="info">
          {cancellation.reason === 'not_paid' ? (
            <InfoIcon className="size-4 text-primary" aria-hidden="true" />
          ) : (
            <BanIcon className="size-4 text-muted-foreground" aria-hidden="true" />
          )}
          <AlertTitle>{t('Cancellation not available')}</AlertTitle>
          <AlertDescription>
            {cancellation.reason
              ? t(CANCELLATION_BLOCK_MESSAGES[cancellation.reason])
              : t('This booking cannot be cancelled.')}
            {cancellation.reason === 'deadline_passed' && cancellation.deadline ? (
              <span className="mt-1 block text-xs text-muted-foreground">
                {t('Deadline was {{deadline}}.', {
                  deadline: formatDateTime(cancellation.deadline),
                })}
              </span>
            ) : null}
          </AlertDescription>
        </Alert>
      )}
    </section>
  );
}
