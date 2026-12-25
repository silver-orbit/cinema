import type { BankAccount, RefundSource, RefundStatus } from '@repo/contracts';
import { AlertTriangleIcon, CheckCircle2Icon, LandmarkIcon, RotateCcwIcon } from 'lucide-react';
import { useState } from 'react';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { useSubmitRefundAccount } from '@/api/generated/endpoints/refunds/refunds';
import { ErrorCode, type BookingDetailResponseDataRefundsItem } from '@/api/generated/model';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatTime } from '@/lib/format';
import { BankAccountForm } from './bank-account-form';
import { getBankName } from './booking.helpers';

const REFUND_STATUS_META: Record<
  RefundStatus,
  { label: string; description: string; className: string }
> = {
  awaiting_account: {
    label: 'Account required',
    description:
      'Enter your receiving bank account or MoMo wallet so the cinema can send your refund.',
    className: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  },
  requested: {
    label: 'Pending transfer',
    description:
      'Your receiving account has been submitted and is waiting for the cinema to transfer.',
    className: 'border-sky-500/30 bg-sky-500/15 text-sky-300',
  },
  processing: {
    label: 'Processing',
    description: 'Your refund transfer is currently being processed.',
    className: 'border-indigo-500/30 bg-indigo-500/15 text-indigo-300',
  },
  succeeded: {
    label: 'Refunded',
    description: 'Your refund transfer has been completed.',
    className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  failed: {
    label: 'Failed',
    description: 'This refund transfer failed. Please contact the cinema for assistance.',
    className: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
  },
};

const REFUND_SOURCE_META: Record<RefundSource, { label: string; badgeClassName: string }> = {
  cancellation: {
    label: 'Ticket cancellation refund',
    badgeClassName: 'border-white/10 bg-white/5 text-foreground',
  },
  late_payment: {
    label: 'Late payment refund',
    badgeClassName: 'border-primary/30 bg-primary/15 text-primary',
  },
};

function formatDateTime(iso: string): string {
  return `${formatDate(iso)} · ${formatTime(iso)}`;
}

type OrderRefundsPanelProps = {
  orderId: string;
  refunds: BookingDetailResponseDataRefundsItem[];
  /** Called after a successful account submission or 409 REFUND.INVALID_STATUS to refresh the order. */
  onOrderUpdated: () => void;
  /** Called if a guest lookup session expires (401) while submitting a receiving account. */
  onSessionExpired?: () => void;
};

/**
 * Shared customer & guest refund status tracker and receiving account submission flow (#302).
 * Renders for any order status (including expired and cancelled orders with late-payment refunds).
 */
export function OrderRefundsPanel({
  orderId,
  refunds,
  onOrderUpdated,
  onSessionExpired,
}: OrderRefundsPanelProps) {
  const [editingRefundId, setEditingRefundId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    refundId: string;
    variant: 'info' | 'warning';
    title: string;
    description: string;
  } | null>(null);

  const submitMutation = useSubmitRefundAccount();

  if (refunds.length === 0) return null;

  const handleSubmitAccount = async (refundId: string, account: BankAccount) => {
    setFeedback(null);
    try {
      await submitMutation.mutateAsync({
        id: orderId,
        refundId,
        data: {
          bankBin: account.bankBin,
          accountNumber: account.accountNumber,
          accountName: account.accountName,
        },
      });
      setEditingRefundId(null);
      setFeedback({
        refundId,
        variant: 'info',
        title: 'Receiving account submitted',
        description: 'Your refund request is now pending transfer.',
      });
      onOrderUpdated();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setEditingRefundId(null);
        onSessionExpired?.();
        return;
      }
      if (
        error instanceof ApiError &&
        (error.code === ErrorCode.REFUNDINVALID_STATUS || error.status === 409)
      ) {
        setEditingRefundId(null);
        setFeedback({
          refundId,
          variant: 'warning',
          title: 'Refund already updated',
          description: getErrorMessage(error),
        });
        onOrderUpdated();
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
          Refunds
        </h2>
        <span className="text-xs text-muted-foreground">
          {refunds.length === 1 ? '1 refund request' : `${refunds.length} refund requests`}
        </span>
      </div>

      <ul className="space-y-4" aria-label="Refund requests">
        {refunds.map((refund) => {
          const statusMeta = REFUND_STATUS_META[refund.status] ?? {
            label: refund.status,
            description: '',
            className: 'border-white/10 bg-white/5 text-muted-foreground',
          };
          const sourceMeta = REFUND_SOURCE_META[refund.source] ?? {
            label: refund.source,
            badgeClassName: 'border-white/10 bg-white/5 text-foreground',
          };
          const canEnterAccount = refund.status === 'awaiting_account';
          const isEditing = canEnterAccount && editingRefundId === refund.refundId;
          const cardFeedback = feedback?.refundId === refund.refundId ? feedback : null;

          return (
            <li
              key={refund.refundId}
              className="space-y-4 rounded-xl border border-white/10 bg-background/40 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                        sourceMeta.badgeClassName,
                      )}
                    >
                      {sourceMeta.label}
                    </span>
                    <span
                      className={cn(
                        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                        statusMeta.className,
                      )}
                    >
                      {statusMeta.label}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">{statusMeta.description}</p>
                </div>

                <div className="text-right">
                  <p className="text-lg font-extrabold text-foreground">
                    {formatCurrency(refund.amount)}
                  </p>
                  <p className="text-xs text-muted-foreground">{refund.percent}% of payment</p>
                </div>
              </div>

              {canEnterAccount && refund.accountIssue ? (
                <Alert variant="warning">
                  <AlertTriangleIcon className="size-4" aria-hidden="true" />
                  <AlertTitle>Account issue reported</AlertTitle>
                  <AlertDescription>{refund.accountIssue}</AlertDescription>
                </Alert>
              ) : null}

              {cardFeedback ? (
                <Alert variant={cardFeedback.variant}>
                  {cardFeedback.variant === 'info' ? (
                    <CheckCircle2Icon className="size-4 text-primary" aria-hidden="true" />
                  ) : (
                    <AlertTriangleIcon className="size-4" aria-hidden="true" />
                  )}
                  <AlertTitle>{cardFeedback.title}</AlertTitle>
                  <AlertDescription>{cardFeedback.description}</AlertDescription>
                </Alert>
              ) : null}

              <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2 sm:col-span-2">
                  <dt className="flex items-center gap-1.5 text-muted-foreground">
                    <LandmarkIcon className="size-3.5" aria-hidden="true" />
                    Receiving account
                  </dt>
                  <dd className="text-right font-medium text-foreground">
                    {refund.account ? (
                      <span>
                        {getBankName(refund.account.bankBin)} ·{' '}
                        <span className="font-mono">{refund.account.accountNumberMasked}</span> ·{' '}
                        {refund.account.accountName}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">Not provided yet</span>
                    )}
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="text-muted-foreground">Requested</dt>
                  <dd className="font-medium text-foreground">
                    {formatDateTime(refund.createdAt)}
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="text-muted-foreground">Completed</dt>
                  <dd className="font-medium text-foreground">
                    {refund.completedAt ? formatDateTime(refund.completedAt) : '—'}
                  </dd>
                </div>
              </dl>

              {canEnterAccount && !isEditing ? (
                <div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      submitMutation.reset();
                      setFeedback(null);
                      setEditingRefundId(refund.refundId);
                    }}
                  >
                    {refund.accountIssue || refund.account
                      ? 'Update receiving account'
                      : 'Enter receiving account'}
                  </Button>
                </div>
              ) : null}

              {isEditing ? (
                <BankAccountForm
                  idPrefix={`refund-${refund.refundId}`}
                  refundAmount={refund.amount}
                  submitLabel="Confirm and submit account"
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
