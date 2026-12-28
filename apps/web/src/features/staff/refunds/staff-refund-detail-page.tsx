import type { BankAccount } from '@repo/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircleIcon, ArrowLeftIcon, CheckIcon, CopyIcon, RefreshCwIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useParams } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import {
  completeRefund,
  enterRefundAccount,
  failRefund,
  getGetAdminRefundQueryKey,
  getListAdminRefundsQueryKey,
  useGetAdminRefund,
} from '@/api/generated/endpoints/refunds/refunds';
import {
  ErrorCode,
  type AdminRefundDto,
  type AdminRefundResponse,
  type CompleteRefundRequest,
} from '@/api/generated/model';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { getBankName } from '@/features/bookings/booking.helpers';
import { staffRequest } from '@/features/staff/request-timeout';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDateMinute, formatDateTime } from '@/lib/format';
import { CompleteRefundDialog } from './complete-refund-dialog';
import { EnterAccountDialog } from './enter-account-dialog';
import {
  isSameAccount,
  isUncertain,
  REFUND_SOURCE_META,
  REFUND_STATUS_META,
  type RefundAccount,
} from './refunds.helpers';
import { ReportAccountDialog } from './report-account-dialog';

const COPY_MESSAGES = {
  amount: {
    done: tKey('Amount copied.', 'staff'),
    failed: tKey('Could not copy amount.', 'staff'),
  },
  accountNumber: {
    done: tKey('Account number copied.', 'staff'),
    failed: tKey('Could not copy account number.', 'staff'),
  },
  accountName: {
    done: tKey('Account holder copied.', 'staff'),
    failed: tKey('Could not copy account holder.', 'staff'),
  },
} as const;
type CopyField = keyof typeof COPY_MESSAGES;

const ORDER_STATUS_LABELS: Record<AdminRefundDto['order']['status'], string> = {
  pending: tKey('pending', 'staff'),
  pending_payment: tKey('pending payment', 'staff'),
  paid: tKey('paid', 'staff'),
  expired: tKey('expired', 'staff'),
  cancelled: tKey('cancelled', 'staff'),
};

type Notice = { title: string; text: string; needsRefresh?: boolean };

export function StaffRefundDetailPage() {
  const { t } = useTranslation('staff');
  const { refundId = '' } = useParams();
  const qc = useQueryClient();

  const refundQuery = useGetAdminRefund(refundId, {
    query: {
      enabled: Boolean(refundId),
      staleTime: 0,
      refetchOnMount: 'always',
    },
  });

  const { state } = useLocation() as { state: { listSearch?: string } | null };
  const listHref = `/staff/refunds${state?.listSearch ?? ''}`;

  const [copiedField, setCopiedField] = useState<CopyField | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [dialog, setDialog] = useState<'complete' | 'report' | 'enter-account' | null>(null);
  const [seenAccount, setSeenAccount] = useState<RefundAccount | null>(null);

  const refund = refundQuery.data?.data ?? null;
  const payableAccount = refund?.status === 'requested' ? refund.account : null;
  if (payableAccount && !seenAccount) setSeenAccount(payableAccount);
  // Staff may have sent the money to the account they saw first, so a new one is never swapped in.
  const hasNewAccount =
    payableAccount !== null && seenAccount !== null && !isSameAccount(payableAccount, seenAccount);

  const copyValue = async (field: CopyField, value: string) => {
    try {
      await navigator.clipboard?.writeText(value);
      setCopiedField(field);
      toast.success(t(COPY_MESSAGES[field].done));
      setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 2000);
    } catch {
      toast.error(t(COPY_MESSAGES[field].failed));
    }
  };

  const refresh = async () => {
    const { isError } = await refundQuery.refetch();
    if (!isError) setNotice(null);
  };

  /** Saves the answer of the server; when the refund moved on meanwhile, loads its latest state. */
  const save = async (send: () => Promise<AdminRefundResponse>, success: string) => {
    setNotice(null);
    try {
      const saved = await send();
      qc.setQueryData(getGetAdminRefundQueryKey(refundId), saved);
      setSeenAccount(null);
      toast.success(success);
      void qc.invalidateQueries({ queryKey: getListAdminRefundsQueryKey() });
    } catch (error) {
      const code = error instanceof ApiError ? error.code : undefined;
      if (code === ErrorCode.REFUNDINVALID_STATUS) {
        setNotice({
          title: t('Refund already handled'),
          text: t(
            'This refund was already updated, maybe by someone else. The latest status is shown below.',
          ),
        });
      } else if (code !== ErrorCode.REFUNDACCOUNT_CHANGED) {
        throw error;
      }
      await refundQuery.refetch();
    }
  };

  /** Without a clear answer the action may be recorded, so staff must read the status first. */
  const saveOnce = async (send: () => Promise<AdminRefundResponse>, success: string) => {
    try {
      await save(send, success);
    } catch (error) {
      if (!isUncertain(error)) throw error;
      setNotice({
        title: t('No response from server'),
        text: t(
          'The action may already be recorded. Refresh the status before trying again, and do not transfer twice.',
        ),
        needsRefresh: true,
      });
    }
  };

  const complete = (body: CompleteRefundRequest) =>
    saveOnce(
      () => completeRefund(refundId, body, staffRequest()),
      t('Refund marked as completed.'),
    );

  const reportWrongAccount = (reason: string) =>
    saveOnce(
      () => failRefund(refundId, { reason }, staffRequest()),
      t('Wrong account reported. The customer will be asked for another one.'),
    );

  const enterAccount = (body: BankAccount & { transferNote: string }) =>
    save(() => enterRefundAccount(refundId, body), t('Customer receiving account saved.'));

  if (refundQuery.isPending) {
    return (
      <div role="status" className="max-w-3xl space-y-4" aria-label={t('Loading refund details')}>
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    );
  }

  if (!refund || refundQuery.isError) {
    return (
      <div className="max-w-xl space-y-4">
        <BackLink to={listHref} />
        <LoadIssue error={refundQuery.error} onRetry={() => void refundQuery.refetch()} />
      </div>
    );
  }

  const statusMeta = REFUND_STATUS_META[refund.status];
  const sourceMeta = REFUND_SOURCE_META[refund.source];
  const isLocked = hasNewAccount || notice?.needsRefresh === true;
  const closeDialog = () => setDialog(null);
  const acceptNewAccount = () => {
    closeDialog();
    setSeenAccount(payableAccount);
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BackLink to={listHref} />
        <Button
          variant="outline"
          size="sm"
          onClick={() => void refresh()}
          disabled={refundQuery.isFetching}
        >
          <RefreshCwIcon
            className={cn('mr-1.5 size-4', refundQuery.isFetching && 'animate-spin')}
            aria-hidden="true"
          />
          {t('Refresh')}
        </Button>
      </div>

      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium',
              statusMeta.badgeClass,
            )}
          >
            {t(statusMeta.label)}
          </span>
          <span
            className={cn(
              'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium',
              sourceMeta.badgeClass,
            )}
          >
            {t(sourceMeta.shortLabel)} ({refund.percent}%)
          </span>
        </div>
        <h1 className="text-2xl font-semibold">
          {t('Refund for booking')} <span className="font-mono">{refund.order.bookingCode}</span>
        </h1>
        <p className="text-sm text-muted-foreground">{t(statusMeta.description)}</p>
      </header>

      {notice && (
        <Alert variant="warning">
          <AlertCircleIcon aria-hidden="true" />
          <AlertTitle>{notice.title}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>{notice.text}</span>
            {notice.needsRefresh && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void refresh()}
                disabled={refundQuery.isFetching}
              >
                {t('Refresh status')}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      {hasNewAccount && (
        <Alert variant="warning">
          <AlertCircleIcon aria-hidden="true" />
          <AlertTitle>{t('Receiving account changed')}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>
              {t(
                'The account was {{bank}}, ending in {{suffix}}, when you opened this refund. If you already sent money there, check that transfer before sending again.',
                {
                  bank: getBankName(seenAccount.bankBin),
                  suffix: seenAccount.accountNumber.slice(-4),
                },
              )}
            </span>
            <Button variant="outline" size="sm" onClick={acceptNewAccount}>
              {t('Use the new account')}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <section
        aria-labelledby="refund-transfer-heading"
        className="space-y-4 rounded-xl border border-border bg-panel p-5"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-4">
          <div>
            <h2
              id="refund-transfer-heading"
              className="text-sm font-semibold uppercase tracking-wide text-muted-foreground"
            >
              {t('Transfer amount (locked)')}
            </h2>
            <p className="mt-1 text-2xl font-bold text-primary tabular-nums">
              {formatCurrency(refund.amount)}
            </p>
            <p className="text-xs text-muted-foreground">
              {t('{{percent}}% of {{amount}} ({{source}})', {
                percent: refund.percent,
                amount: formatCurrency(refund.order.totalAmount),
                source: t(sourceMeta.shortLabel),
              })}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void copyValue('amount', String(refund.amount))}
          >
            {copiedField === 'amount' ? (
              <CheckIcon className="mr-1.5 size-3.5 text-success" aria-hidden="true" />
            ) : (
              <CopyIcon className="mr-1.5 size-3.5" aria-hidden="true" />
            )}
            {t('Copy amount')}
          </Button>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            {t('Receiving bank account')}
          </h3>
          {refund.account ? (
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-lg border border-border bg-surface p-3">
                <dt className="text-xs text-muted-foreground">{t('Bank')}</dt>
                <dd className="mt-1 font-medium">{getBankName(refund.account.bankBin)}</dd>
              </div>
              <div className="flex items-start justify-between gap-2 rounded-lg border border-border bg-surface p-3">
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{t('Account number')}</dt>
                  <dd className="mt-1 break-all font-mono font-semibold">
                    {refund.account.accountNumber}
                  </dd>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={t('Copy account number')}
                  onClick={() => void copyValue('accountNumber', refund.account!.accountNumber)}
                >
                  {copiedField === 'accountNumber' ? (
                    <CheckIcon className="size-3.5 text-success" aria-hidden="true" />
                  ) : (
                    <CopyIcon className="size-3.5" aria-hidden="true" />
                  )}
                </Button>
              </div>
              <div className="flex items-start justify-between gap-2 rounded-lg border border-border bg-surface p-3 sm:col-span-2">
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{t('Account holder')}</dt>
                  <dd className="mt-1 font-semibold">{refund.account.accountName}</dd>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={t('Copy account holder')}
                  onClick={() => void copyValue('accountName', refund.account!.accountName)}
                >
                  {copiedField === 'accountName' ? (
                    <CheckIcon className="size-3.5 text-success" aria-hidden="true" />
                  ) : (
                    <CopyIcon className="size-3.5" aria-hidden="true" />
                  )}
                </Button>
              </div>
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t('The customer has not provided a receiving bank account yet.')}
            </p>
          )}
          {refund.status === 'awaiting_account' && (
            <div className="space-y-3 rounded-lg border border-dashed border-border bg-surface/50 p-4 text-sm">
              {refund.accountIssue && (
                <p className="text-warning">
                  {t('Do not transfer. Reported issue: {{issue}}', { issue: refund.accountIssue })}
                </p>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDialog('enter-account')}
              >
                {t('Enter account for customer')}
              </Button>
            </div>
          )}
        </div>

        {payableAccount && (
          <div className="flex flex-wrap gap-3 border-t border-border pt-4">
            <Button type="button" disabled={isLocked} onClick={() => setDialog('complete')}>
              {t('Refund')}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="border-error/35 text-error hover:bg-destructive/15"
              disabled={isLocked}
              onClick={() => setDialog('report')}
            >
              {t('Report wrong account')}
            </Button>
          </div>
        )}
      </section>

      {refund.status === 'succeeded' ? (
        <section
          aria-labelledby="refund-result-heading"
          className="space-y-3 rounded-xl border border-success/30 bg-success/10 p-5"
        >
          <h2 id="refund-result-heading" className="text-sm font-semibold text-success">
            {t('Transfer recorded')}
          </h2>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">{t('Transaction reference')}</dt>
              <dd className="font-mono font-medium">{refund.transactionRef ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t('Processed by')}</dt>
              <dd>{refund.processedBy ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t('Completed at')}</dt>
              <dd>{refund.completedAt ? formatDateTime(refund.completedAt) : '—'}</dd>
            </div>
            {refund.note ? (
              <div className="sm:col-span-2">
                <dt className="text-xs text-muted-foreground">{t('Internal note')}</dt>
                <dd>{refund.note}</dd>
              </div>
            ) : null}
          </dl>
        </section>
      ) : null}

      <section
        aria-labelledby="refund-order-heading"
        className="space-y-3 rounded-xl border border-border bg-panel p-5"
      >
        <h2
          id="refund-order-heading"
          className="text-sm font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {t('Order details')}
        </h2>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">{t('Movie')}</dt>
            <dd className="font-medium">{refund.order.movieTitle}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('Cinema')}</dt>
            <dd>{refund.order.cinemaName}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('Showtime')}</dt>
            <dd>{formatDateMinute(refund.order.startAt)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('Order status')}</dt>
            <dd className="first-letter:uppercase">
              {t(ORDER_STATUS_LABELS[refund.order.status])}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('Requested at')}</dt>
            <dd>{formatDateTime(refund.createdAt)}</dd>
          </div>
        </dl>
      </section>

      {dialog === 'complete' && seenAccount && !hasNewAccount && (
        <CompleteRefundDialog
          refund={refund}
          account={seenAccount}
          onSubmit={complete}
          onClose={closeDialog}
        />
      )}
      {dialog === 'report' && !hasNewAccount && (
        <ReportAccountDialog onSubmit={reportWrongAccount} onClose={closeDialog} />
      )}
      {dialog === 'enter-account' && (
        <EnterAccountDialog
          refundAmount={refund.amount}
          onSubmit={enterAccount}
          onClose={closeDialog}
        />
      )}
    </div>
  );
}

function BackLink({ to }: { to: string }) {
  const { t } = useTranslation('staff');
  return (
    <Button asChild variant="outline" size="sm">
      <Link to={to}>
        <ArrowLeftIcon className="mr-1.5 size-4" aria-hidden="true" />
        {t('Back to refunds')}
      </Link>
    </Button>
  );
}

function LoadIssue({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useTranslation('staff');
  const status = error instanceof ApiError ? error.status : undefined;
  if (status === 404) {
    return (
      <Alert variant="info">
        <AlertCircleIcon aria-hidden="true" />
        <AlertTitle>{t('Refund not found')}</AlertTitle>
        <AlertDescription>
          {t('This refund request does not exist or belongs to another cinema.')}
        </AlertDescription>
      </Alert>
    );
  }
  if (status === 403) {
    return (
      <Alert variant="error">
        <AlertCircleIcon aria-hidden="true" />
        <AlertTitle>{t('Access denied')}</AlertTitle>
        <AlertDescription>
          {t('You do not have permission to view or process this refund request.')}
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <Alert variant="error">
      <AlertCircleIcon aria-hidden="true" />
      <AlertTitle>{t('Could not load refund details')}</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center gap-3">
        <span>{getErrorMessage(error)}</span>
        <Button variant="outline" size="sm" onClick={onRetry}>
          {t('Try again')}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
