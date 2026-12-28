import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  ArrowLeftIcon,
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  Loader2Icon,
  RefreshCwIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { useListAdminOrderPayments } from '@/api/generated/endpoints/orders/orders';
import {
  getGetAdminReconciliationQueryKey,
  getListAdminReconciliationsQueryKey,
  useCloseAdminReconciliation,
  useGetAdminReconciliation,
} from '@/api/generated/endpoints/reconciliations/reconciliations';
import {
  CloseReconciliationRequestResolution,
  CloseReconciliationRequestStatus,
  ErrorCode,
} from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDateMinute, formatDateTime } from '@/lib/format';
import {
  CLOSE_RESOLUTIONS,
  CLOSE_STATUSES,
  formatReconciliationReason,
  getDiscrepancyInfo,
  PAYMENT_ATTEMPT_STATUS_META,
  RECONCILIATION_RESOLUTION_META,
  RECONCILIATION_STATUS_META,
} from './reconciliations.helpers';

export function ReconciliationDetailPage() {
  const { t } = useTranslation('admin');
  const { id = '' } = useParams();
  const qc = useQueryClient();

  const detailQuery = useGetAdminReconciliation(id, {
    query: {
      enabled: Boolean(id),
      staleTime: 0,
      refetchOnMount: 'always',
    },
  });

  const detail = detailQuery.data?.data ?? null;

  const orderPaymentsQuery = useListAdminOrderPayments(detail?.orderId ?? '', {
    query: {
      enabled: Boolean(detail?.orderId),
    },
  });

  const closeMutation = useCloseAdminReconciliation({
    mutation: {
      onSuccess: () => {
        void qc.invalidateQueries({ queryKey: getGetAdminReconciliationQueryKey(id) });
        void qc.invalidateQueries({ queryKey: getListAdminReconciliationsQueryKey() });
      },
    },
  });

  const [closeStatus, setCloseStatus] = useState<CloseReconciliationRequestStatus>(
    CloseReconciliationRequestStatus.resolved,
  );
  const [resolution, setResolution] = useState<CloseReconciliationRequestResolution>(
    CloseReconciliationRequestResolution.refunded,
  );
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [alreadyClosedNotice, setAlreadyClosedNotice] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  const handleCopyEmail = async (email: string) => {
    if (!navigator.clipboard?.writeText) {
      toast.error(t('Could not copy email.'));
      return;
    }
    try {
      await navigator.clipboard.writeText(email);
      setCopiedEmail(true);
      toast.success(t('Customer email copied.'));
      setTimeout(() => setCopiedEmail(false), 2000);
    } catch {
      toast.error(t('Could not copy email.'));
    }
  };

  const handleOpenConfirm = () => {
    const trimmed = note.trim();
    if (!trimmed) {
      setFormError(t('Enter a note describing how this case was handled.'));
      return;
    }
    if (trimmed.length > 1000) {
      setFormError(t('Note must be 1000 characters or fewer.'));
      return;
    }
    setFormError(null);
    setConfirmOpen(true);
  };

  const handleConfirmClose = async () => {
    if (!detail || closeMutation.isPending) return;
    setFormError(null);
    setAlreadyClosedNotice(null);
    try {
      await closeMutation.mutateAsync({
        id: detail.reconciliationId,
        data: {
          status: closeStatus,
          resolution,
          note: note.trim(),
        },
      });
      setNote('');
      toast.success(t('Reconciliation case closed.'));
    } catch (error) {
      if (
        error instanceof ApiError &&
        (error.code === ErrorCode.RECONCILIATIONALREADY_CLOSED || error.status === 409)
      ) {
        const refreshed = await detailQuery.refetch();
        void qc.invalidateQueries({ queryKey: getListAdminReconciliationsQueryKey() });
        const latest = refreshed.data?.data;
        const closedBy = latest?.resolvedBy
          ? latest.resolvedAt
            ? t('This case was already closed by {{name}} at {{time}}.', {
                name: latest.resolvedBy,
                time: formatDateTime(latest.resolvedAt),
              })
            : t('This case was already closed by {{name}}.', { name: latest.resolvedBy })
          : t('This reconciliation case was already closed by another admin.');
        setAlreadyClosedNotice(closedBy);
        return;
      }
      if (error instanceof ApiError && error.status === 503) {
        setFormError(
          t(
            'Payment service is temporarily unavailable (503). Your decision was not confirmed; try again in a moment.',
          ),
        );
        return;
      }
      if (error instanceof ApiError && error.status === 504) {
        setFormError(
          t(
            'The request timed out (504). Submit the same decision again to confirm without creating a duplicate audit entry.',
          ),
        );
        return;
      }
      setFormError(getErrorMessage(error));
    }
  };

  if (detailQuery.isPending) {
    return (
      <div className="max-w-3xl space-y-4" aria-label={t('Loading reconciliation details')}>
        <Skeleton className="h-8 w-52" />
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-44 w-full rounded-xl" />
      </div>
    );
  }

  const isNotFound =
    detailQuery.error instanceof ApiError &&
    (detailQuery.error.status === 404 ||
      detailQuery.error.code === ErrorCode.RECONCILIATIONNOT_FOUND);
  const isPaymentUnavailable =
    detailQuery.error instanceof ApiError && detailQuery.error.status === 503;

  if (isNotFound) {
    return (
      <div className="max-w-xl space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link to="/admin/reconciliations">
            <ArrowLeftIcon className="mr-1.5 size-4" aria-hidden="true" />
            {t('Back to reconciliations')}
          </Link>
        </Button>
        <Alert variant="info">
          <AlertCircleIcon aria-hidden="true" />
          <AlertTitle>{t('Reconciliation case not found')}</AlertTitle>
          <AlertDescription>{t('This reconciliation case does not exist.')}</AlertDescription>
        </Alert>
      </div>
    );
  }

  if (!detail || detailQuery.isError) {
    return (
      <div className="max-w-xl space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link to="/admin/reconciliations">
            <ArrowLeftIcon className="mr-1.5 size-4" aria-hidden="true" />
            {t('Back to reconciliations')}
          </Link>
        </Button>
        <Alert variant="error">
          <AlertCircleIcon aria-hidden="true" />
          <AlertTitle>
            {isPaymentUnavailable
              ? t('Payment service unavailable')
              : t('Could not load reconciliation case')}
          </AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>
              {isPaymentUnavailable
                ? t('The payment service did not respond (503). Wait a moment and try again.')
                : getErrorMessage(detailQuery.error)}
            </span>
            <Button variant="outline" size="sm" onClick={() => void detailQuery.refetch()}>
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const statusMeta = RECONCILIATION_STATUS_META[detail.status];
  const discrepancy = getDiscrepancyInfo(detail.expectedAmount, detail.receivedAmount);
  const attempts = orderPaymentsQuery.data?.data ?? [];
  /* i18n-dynamic */
  const statusLabel = t(statusMeta.label);
  /* i18n-dynamic */
  const closeStatusLabel = t(RECONCILIATION_STATUS_META[closeStatus].label);
  /* i18n-dynamic */
  const closeResolutionLabel = t(RECONCILIATION_RESOLUTION_META[resolution].label);

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="outline" size="sm">
          <Link to="/admin/reconciliations">
            <ArrowLeftIcon className="mr-1.5 size-4" aria-hidden="true" />
            {t('Back to reconciliations')}
          </Link>
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void detailQuery.refetch();
            if (detail.orderId) void orderPaymentsQuery.refetch();
          }}
          disabled={detailQuery.isFetching}
        >
          <RefreshCwIcon
            className={cn('mr-1.5 size-4', detailQuery.isFetching && 'animate-spin')}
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
            {statusLabel}
          </span>
          <span className="rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 text-xs font-medium text-soft-foreground">
            {formatReconciliationReason(detail.reason, t)}
          </span>
        </div>
        <h1 className="text-2xl font-semibold">
          {detail.orderId
            ? t('Reconciliation for {{code}}', {
                code: detail.bookingCode ?? detail.orderId.slice(0, 8),
              })
            : t('Unmatched payment reconciliation')}
        </h1>
        <p className="font-mono text-xs text-muted-foreground">
          {t('Case ID: {{id}}', { id: detail.reconciliationId })}
        </p>
      </header>

      {alreadyClosedNotice ? (
        <Alert variant="warning">
          <AlertTriangleIcon aria-hidden="true" />
          <AlertTitle>{t('Case already closed')}</AlertTitle>
          <AlertDescription>{alreadyClosedNotice}</AlertDescription>
        </Alert>
      ) : null}

      {detail.settledPaymentOutcome ? (
        <Alert variant="warning">
          <AlertTriangleIcon aria-hidden="true" />
          <AlertTitle>{t('Payment attempt already settled by Core')}</AlertTitle>
          <AlertDescription>
            {detail.settledPaymentOutcome === 'applied'
              ? t(
                  'Core already applied a receipt on this payment attempt to the order. Verify carefully before issuing any external refund to avoid refunding twice.',
                )
              : t(
                  'Core already opened a refund request (refund_pending) for this payment attempt. Do not refund the customer a second time.',
                )}
          </AlertDescription>
        </Alert>
      ) : null}

      <section
        aria-labelledby="reconciliation-amounts-heading"
        className="space-y-4 rounded-xl border border-border bg-panel p-5"
      >
        <h2
          id="reconciliation-amounts-heading"
          className="text-sm font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {t('Payment amounts')}
        </h2>
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <div className="rounded-lg border border-border bg-surface p-3.5">
            <dt className="text-xs text-muted-foreground">{t('Expected amount')}</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums">
              {detail.expectedAmount !== null ? formatCurrency(detail.expectedAmount) : '—'}
            </dd>
          </div>
          <div className="rounded-lg border border-border bg-surface p-3.5">
            <dt className="text-xs text-muted-foreground">{t('Received amount')}</dt>
            <dd className="mt-1 text-lg font-bold text-primary tabular-nums">
              {detail.receivedAmount !== null ? formatCurrency(detail.receivedAmount) : '—'}
            </dd>
          </div>
          <div className="rounded-lg border border-border bg-surface p-3.5">
            <dt className="text-xs text-muted-foreground">{t('Discrepancy')}</dt>
            <dd className="mt-1 text-sm font-semibold">
              {discrepancy.kind === 'underpaid' ? (
                <span className="text-warning">
                  {t('Short by {{amount}}', { amount: formatCurrency(discrepancy.diff) })}
                </span>
              ) : discrepancy.kind === 'overpaid' ? (
                <span className="text-sky-300">
                  {t('Over by {{amount}}', { amount: formatCurrency(discrepancy.diff) })}
                </span>
              ) : discrepancy.kind === 'exact' ? (
                <span>{t('Exact amount')}</span>
              ) : (
                <span className="text-muted-foreground">{t('No expected amount')}</span>
              )}
            </dd>
          </div>
        </dl>

        <dl className="grid gap-3 border-t border-border pt-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-muted-foreground">{t('Provider reference')}</dt>
            <dd className="font-mono">
              {detail.providerRefSuffix ? `•••• ${detail.providerRefSuffix}` : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('Occurred at')}</dt>
            <dd>{detail.occurredAt ? formatDateTime(detail.occurredAt) : '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('Case opened')}</dt>
            <dd>{formatDateTime(detail.createdAt)}</dd>
          </div>
        </dl>
      </section>

      <section
        aria-labelledby="reconciliation-customer-heading"
        className="space-y-3 rounded-xl border border-border bg-panel p-5"
      >
        <h2
          id="reconciliation-customer-heading"
          className="text-sm font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {t('Customer & order')}
        </h2>
        {detail.orderId ? (
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">{t('Booking code')}</dt>
              <dd className="mt-0.5 flex items-center gap-2">
                <span className="font-mono font-semibold">{detail.bookingCode ?? '—'}</span>
                <Button asChild variant="outline" size="sm" className="h-7 px-2 text-xs">
                  <Link to={`/admin/orders/${detail.orderId}`}>
                    {t('View order')}
                    <ExternalLinkIcon className="ml-1 size-3" aria-hidden="true" />
                  </Link>
                </Button>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t('Cinema')}</dt>
              <dd className="mt-0.5">{detail.cinemaName ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t('Customer name')}</dt>
              <dd className="mt-0.5 font-medium">{detail.customerName ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t('Customer email')}</dt>
              <dd className="mt-0.5 flex flex-wrap items-center gap-2">
                <span className="break-all font-mono">{detail.customerEmail ?? '—'}</span>
                {detail.customerEmail ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    aria-label={t('Copy customer email')}
                    onClick={() => void handleCopyEmail(detail.customerEmail!)}
                  >
                    {copiedEmail ? (
                      <CheckIcon className="size-3 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <CopyIcon className="size-3" aria-hidden="true" />
                    )}
                  </Button>
                ) : null}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="rounded-lg border border-dashed border-border bg-surface/50 p-3.5 text-sm text-muted-foreground">
            {t(
              'This payment could not be matched to any order. You can still investigate using the provider reference and close this case below.',
            )}
          </p>
        )}
      </section>

      {detail.orderId ? (
        <section
          aria-labelledby="reconciliation-attempts-heading"
          className="space-y-3 rounded-xl border border-border bg-panel p-5"
        >
          <h2
            id="reconciliation-attempts-heading"
            className="text-sm font-semibold uppercase tracking-wide text-muted-foreground"
          >
            {t('Order payment attempts')}
          </h2>
          {orderPaymentsQuery.isPending ? (
            <Skeleton
              className="h-20 w-full rounded-lg"
              aria-label={t('Loading payment attempts')}
            />
          ) : orderPaymentsQuery.isError ? (
            <Alert variant="warning">
              <AlertCircleIcon aria-hidden="true" />
              <AlertTitle>{t('Could not load payment attempts')}</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center gap-3">
                <span>
                  {orderPaymentsQuery.error instanceof ApiError &&
                  orderPaymentsQuery.error.status === 503
                    ? t('Payment service is temporarily unavailable (503).')
                    : getErrorMessage(orderPaymentsQuery.error)}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void orderPaymentsQuery.refetch()}
                >
                  {t('Try again')}
                </Button>
              </AlertDescription>
            </Alert>
          ) : attempts.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('No payment attempts recorded for this order.')}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[580px] text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-surface text-muted-foreground uppercase">
                    <th className="px-3 py-2">{t('Amount')}</th>
                    <th className="px-3 py-2">{t('Status')}</th>
                    <th className="px-3 py-2">{t('Transfer note')}</th>
                    <th className="px-3 py-2">{t('Provider ref')}</th>
                    <th className="px-3 py-2">{t('Created')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {attempts.map((attempt) => {
                    const meta = PAYMENT_ATTEMPT_STATUS_META[attempt.status];
                    return (
                      <tr key={attempt.paymentId}>
                        <td className="px-3 py-2 font-semibold tabular-nums">
                          {formatCurrency(attempt.amount)}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={cn(
                              'inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium',
                              meta.badgeClass,
                            )}
                          >
                            {/* i18n-dynamic */}
                            {t(meta.label)}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono">{attempt.transferNote ?? '—'}</td>
                        <td className="px-3 py-2 font-mono">
                          {attempt.providerRefSuffix ? `•••• ${attempt.providerRefSuffix}` : '—'}
                        </td>
                        <td className="px-3 py-2 text-muted-foreground tabular-nums">
                          {formatDateMinute(attempt.createdAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {detail.status === 'pending' ? (
        <section
          aria-labelledby="reconciliation-close-heading"
          className="space-y-4 rounded-xl border border-border bg-panel p-5"
        >
          <div>
            <h2
              id="reconciliation-close-heading"
              className="text-sm font-semibold uppercase tracking-wide text-muted-foreground"
            >
              {t('Close reconciliation case')}
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {t(
                'Closing a case records the manual review outcome only. It does not change the order status or trigger an automatic refund.',
              )}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="close-status">{t('Outcome status')}</Label>
              <Select
                value={closeStatus}
                onValueChange={(v) => setCloseStatus(v as CloseReconciliationRequestStatus)}
              >
                <SelectTrigger id="close-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CLOSE_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {/* i18n-dynamic */}
                      {t(RECONCILIATION_STATUS_META[s].label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="close-resolution">{t('Resolution')}</Label>
              <Select
                value={resolution}
                onValueChange={(v) => setResolution(v as CloseReconciliationRequestResolution)}
              >
                <SelectTrigger id="close-resolution">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CLOSE_RESOLUTIONS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {/* i18n-dynamic */}
                      {t(RECONCILIATION_RESOLUTION_META[r].label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="close-note">{t('Resolution note')}</Label>
            <textarea
              id="close-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t(
                'Describe how the discrepancy was resolved (e.g. transferred 200,000 VND back, ref FT...)',
              )}
              rows={3}
              maxLength={1000}
              className="w-full rounded-lg border border-input bg-surface px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground"
            />
          </div>

          {formError ? (
            <p role="alert" className="text-sm text-error">
              {formError}
            </p>
          ) : null}

          <Button type="button" disabled={closeMutation.isPending} onClick={handleOpenConfirm}>
            {closeMutation.isPending ? (
              <Loader2Icon className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
            ) : null}
            {t('Close case')}
          </Button>
        </section>
      ) : (
        <section
          aria-labelledby="reconciliation-closed-heading"
          className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5"
        >
          <h2 id="reconciliation-closed-heading" className="text-sm font-semibold text-emerald-300">
            {t('Case closed ({{status}})', { status: statusLabel })}
          </h2>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">{t('Resolution')}</dt>
              <dd className="font-medium">
                {detail.resolution
                  ? /* i18n-dynamic */
                    t(RECONCILIATION_RESOLUTION_META[detail.resolution].label)
                  : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t('Closed by')}</dt>
              <dd>{detail.resolvedBy ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t('Closed at')}</dt>
              <dd>{detail.resolvedAt ? formatDateTime(detail.resolvedAt) : '—'}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted-foreground">{t('Note')}</dt>
              <dd className="whitespace-pre-wrap">{detail.note ?? '—'}</dd>
            </div>
          </dl>
        </section>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('Close this reconciliation case?')}
        description={t(
          'Mark this case as {{status}} ({{resolution}}). This does not modify the order or issue an automatic refund.',
          {
            status: closeStatusLabel,
            resolution: closeResolutionLabel,
          },
        )}
        confirmLabel={t('Confirm close')}
        pendingLabel={t('Closing…')}
        onConfirm={handleConfirmClose}
      />
    </div>
  );
}
