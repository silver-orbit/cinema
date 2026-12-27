import type { BankAccount, RefundSource, RefundStatus } from '@repo/contracts';
import { AlertTriangleIcon, LandmarkIcon, RotateCcwIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { useSubmitRefundAccount } from '@/api/generated/endpoints/refunds/refunds';
import { ErrorCode, type BookingDetailResponseDataRefundsItem } from '@/api/generated/model';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDateMinute } from '@/lib/format';
import { BankAccountForm } from './bank-account-form';
import { getBankName } from './booking.helpers';

const REFUND_STATUS_META: Record<
  RefundStatus,
  { label: string; description: string; className: string }
> = {
  awaiting_account: {
    label: tKey('Account required', 'booking'),
    description: tKey(
      'Enter your receiving bank account or MoMo wallet so the cinema can send your refund.',
      'booking',
    ),
    className: 'border-warning/35 bg-warning/15 text-warning',
  },
  requested: {
    label: tKey('Pending transfer', 'booking'),
    description: tKey(
      'Your receiving account has been submitted and is waiting for the cinema to transfer.',
      'booking',
    ),
    className: 'border-primary/35 bg-primary/15 text-primary',
  },
  processing: {
    label: tKey('Processing', 'booking'),
    description: tKey('Your refund transfer is currently being processed.', 'booking'),
    className: 'border-primary/35 bg-primary/15 text-primary',
  },
  succeeded: {
    label: tKey('Refunded', 'booking'),
    description: tKey('Your refund transfer has been completed.', 'booking'),
    className: 'border-success/35 bg-success/15 text-success',
  },
  failed: {
    label: tKey('Failed', 'booking'),
    description: tKey(
      'This refund transfer failed. Please contact the cinema for assistance.',
      'booking',
    ),
    className: 'border-error/35 bg-destructive/15 text-error',
  },
};

const REFUND_SOURCE_LABELS: Record<RefundSource, string> = {
  cancellation: tKey('Ticket cancellation refund', 'booking'),
  late_payment: tKey('Late payment refund', 'booking'),
};

const badgeClass =
  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold';

type OrderRefundsPanelProps = {
  orderId: string;
  refunds: BookingDetailResponseDataRefundsItem[];
  /** Act on the verified guest lookup even while a customer is signed in in this browser. */
  asGuest?: boolean;
  /** Reloads the order; the form stays busy until it resolves. */
  onOrderUpdated: () => Promise<unknown>;
  onSessionExpired?: () => void;
};

export function OrderRefundsPanel({
  orderId,
  refunds,
  asGuest = false,
  onOrderUpdated,
  onSessionExpired,
}: OrderRefundsPanelProps) {
  const { t } = useTranslation(['booking', 'common']);
  const [editingRefundId, setEditingRefundId] = useState<string | null>(null);
  const submitMutation = useSubmitRefundAccount({
    mutation: { onSuccess: onOrderUpdated },
    request: { anonymous: asGuest },
  });

  if (refunds.length === 0) return null;

  const handleSubmitAccount = async (refundId: string, account: BankAccount) => {
    try {
      await submitMutation.mutateAsync({ id: orderId, refundId, data: account });
      toast.success(t('Receiving account submitted.'));
      setEditingRefundId(null);
    } catch (error) {
      if (!(error instanceof ApiError)) return;
      if (error.status === 401) onSessionExpired?.();
      if (error.code === ErrorCode.REFUNDINVALID_STATUS) {
        toast.error(getErrorMessage(error));
        setEditingRefundId(null);
        await onOrderUpdated();
      }
    }
  };

  return (
    <section
      aria-labelledby="order-refunds-heading"
      className="space-y-4 rounded-2xl border border-white/10 bg-surface p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="order-refunds-heading"
          className="flex items-center gap-2 text-base font-bold text-foreground"
        >
          <RotateCcwIcon className="size-4 text-primary" aria-hidden="true" />
          {t('Refunds')}
        </h2>
        <span className="text-xs text-muted-foreground">
          {t('{{count}} refund request', { count: refunds.length })}
        </span>
      </div>

      <ul className="space-y-4" aria-label={t('Refund requests')}>
        {refunds.map((refund) => {
          const status = REFUND_STATUS_META[refund.status];
          const canEnterAccount = refund.status === 'awaiting_account';
          const isEditing = canEnterAccount && editingRefundId === refund.refundId;

          return (
            <li
              key={refund.refundId}
              className="space-y-4 rounded-xl border border-white/10 bg-background/40 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(badgeClass, 'border-white/15 bg-surface-2 text-foreground')}
                    >
                      {t(REFUND_SOURCE_LABELS[refund.source])}
                    </span>
                    <span className={cn(badgeClass, status.className)}>{t(status.label)}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">{t(status.description)}</p>
                </div>

                <div className="sm:text-right">
                  <p className="text-lg font-extrabold text-foreground">
                    {formatCurrency(refund.amount)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t('{{percent}}% of payment', { percent: refund.percent })}
                  </p>
                </div>
              </div>

              {canEnterAccount && refund.accountIssue ? (
                <Alert variant="warning">
                  <AlertTriangleIcon className="size-4" aria-hidden="true" />
                  <AlertTitle>{t('Account issue reported')}</AlertTitle>
                  <AlertDescription>{refund.accountIssue}</AlertDescription>
                </Alert>
              ) : null}

              <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2 sm:col-span-2">
                  <dt className="flex items-center gap-1.5 text-muted-foreground">
                    <LandmarkIcon className="size-3.5" aria-hidden="true" />
                    {t('Receiving account')}
                  </dt>
                  <dd className="ml-auto text-right font-medium text-foreground">
                    {refund.account ? (
                      <>
                        <span className="block">{refund.account.accountName}</span>
                        <span className="block text-muted-foreground">
                          {getBankName(refund.account.bankBin)}{' '}
                          <span className="font-mono">{refund.account.accountNumberMasked}</span>
                        </span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">{t('Not provided yet')}</span>
                    )}
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="text-muted-foreground">{t('Requested')}</dt>
                  <dd className="font-medium text-foreground">
                    {formatDateMinute(refund.createdAt)}
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="text-muted-foreground">{t('Completed')}</dt>
                  <dd className="font-medium text-foreground">
                    {refund.completedAt ? formatDateMinute(refund.completedAt) : '—'}
                  </dd>
                </div>
              </dl>

              {canEnterAccount && !isEditing ? (
                <div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={submitMutation.isPending}
                    onClick={() => {
                      submitMutation.reset();
                      setEditingRefundId(refund.refundId);
                    }}
                  >
                    {refund.accountIssue || refund.account
                      ? t('Update receiving account')
                      : t('Enter receiving account')}
                  </Button>
                </div>
              ) : null}

              {isEditing ? (
                <BankAccountForm
                  idPrefix={`refund-${refund.refundId}`}
                  refundAmount={refund.amount}
                  submitLabel={t('Confirm and submit account')}
                  isSubmitting={submitMutation.isPending}
                  serverError={submitMutation.error}
                  onSubmit={(account) => handleSubmitAccount(refund.refundId, account)}
                  onCancel={() => {
                    submitMutation.reset();
                    setEditingRefundId(null);
                  }}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
