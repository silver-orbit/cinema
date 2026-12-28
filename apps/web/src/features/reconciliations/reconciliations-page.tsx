import { AlertCircleIcon, RefreshCwIcon, SearchIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { useListAdminReconciliations } from '@/api/generated/endpoints/reconciliations/reconciliations';
import { ListAdminReconciliationsStatus } from '@/api/generated/model';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
import { formatCurrency, formatDateMinute } from '@/lib/format';
import {
  buildListAdminReconciliationsParams,
  formatReconciliationReason,
  getDiscrepancyInfo,
  isValidOrderUuid,
  parseReconciliationsSearch,
  RECONCILIATION_STATUS_META,
  RECONCILIATION_STATUSES,
} from './reconciliations.helpers';

export function ReconciliationsPage() {
  const { t } = useTranslation('admin');
  const [searchParams, setSearchParams] = useSearchParams();
  const search = parseReconciliationsSearch(searchParams);
  const [prevOrderId, setPrevOrderId] = useState(search.orderId);
  const [orderIdInput, setOrderIdInput] = useState(search.orderId);
  const [orderIdError, setOrderIdError] = useState<string | null>(null);

  if (prevOrderId !== search.orderId) {
    setPrevOrderId(search.orderId);
    setOrderIdInput(search.orderId);
    setOrderIdError(null);
  }

  const apiParams = buildListAdminReconciliationsParams(search);
  const query = useListAdminReconciliations(apiParams);

  const updateSearch = (
    patch: Partial<{ status: ListAdminReconciliationsStatus; orderId: string; page: number }>,
  ) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (patch.status !== undefined) {
          if (patch.status === ListAdminReconciliationsStatus.pending) next.delete('status');
          else next.set('status', patch.status);
        }
        if (patch.orderId !== undefined) {
          const trimmed = patch.orderId.trim();
          if (trimmed) next.set('orderId', trimmed);
          else next.delete('orderId');
        }
        if (patch.page !== undefined) {
          if (patch.page <= 1) next.delete('page');
          else next.set('page', String(patch.page));
        } else {
          next.delete('page');
        }
        return next;
      },
      { replace: true },
    );
  };

  const rows = query.data?.data ?? [];
  const meta = query.data?.meta;
  const isPaymentUnavailable = query.error instanceof ApiError && query.error.status === 503;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t('Payment reconciliations')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t(
              'Review payment discrepancies, contact customers, and record manual resolution outcomes.',
            )}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          <RefreshCwIcon
            className={cn('mr-1.5 size-4', query.isFetching && 'animate-spin')}
            aria-hidden="true"
          />
          {t('Refresh')}
        </Button>
      </div>

      <div className="flex flex-wrap items-start gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="reconciliations-status">{t('Status')}</Label>
          <Select
            value={search.status}
            onValueChange={(value) =>
              updateSearch({ status: value as ListAdminReconciliationsStatus })
            }
          >
            <SelectTrigger id="reconciliations-status" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RECONCILIATION_STATUSES.map((status) => (
                <SelectItem key={status} value={status}>
                  {/* i18n-dynamic */}
                  {t(RECONCILIATION_STATUS_META[status].label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <form
          className="flex flex-1 flex-col gap-1.5 sm:max-w-md"
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = orderIdInput.trim();
            if (trimmed && !isValidOrderUuid(trimmed)) {
              setOrderIdError(t('Enter a valid order UUID.'));
              return;
            }
            setOrderIdError(null);
            updateSearch({ orderId: trimmed });
          }}
        >
          <div className="flex flex-wrap items-end gap-2">
            <div className="grid min-w-48 flex-1 gap-1.5">
              <Label htmlFor="reconciliations-order-id">{t('Order ID (optional)')}</Label>
              <Input
                id="reconciliations-order-id"
                value={orderIdInput}
                onChange={(e) => {
                  setOrderIdInput(e.target.value);
                  if (orderIdError) setOrderIdError(null);
                }}
                placeholder={t('Filter by order UUID')}
                aria-invalid={Boolean(orderIdError)}
                autoComplete="off"
              />
            </div>
            <Button type="submit" size="sm" className="h-10">
              <SearchIcon className="mr-1.5 size-4" aria-hidden="true" />
              {t('Filter')}
            </Button>
            {search.orderId ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-10"
                onClick={() => {
                  setOrderIdInput('');
                  setOrderIdError(null);
                  updateSearch({ orderId: '' });
                }}
              >
                {t('Clear filter')}
              </Button>
            ) : null}
          </div>
          {orderIdError ? (
            <p role="alert" className="text-xs text-error">
              {orderIdError}
            </p>
          ) : null}
        </form>
      </div>

      {query.isPending ? (
        <div className="space-y-3" aria-label={t('Loading reconciliation cases')}>
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
        </div>
      ) : query.isError ? (
        <Alert variant="error">
          <AlertCircleIcon aria-hidden="true" />
          <AlertTitle>
            {isPaymentUnavailable
              ? t('Payment service unavailable')
              : t('Could not load reconciliation cases')}
          </AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>
              {isPaymentUnavailable
                ? t('The payment service did not respond (503). Wait a moment and try again.')
                : getErrorMessage(query.error)}
            </span>
            <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-border bg-panel p-8 text-center">
          <p className="text-sm font-medium text-foreground">
            {t('No reconciliation cases found')}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {search.orderId || search.status !== ListAdminReconciliationsStatus.pending
              ? t('Try another status filter or clear the order ID filter.')
              : t('There are currently no pending payment discrepancies to review.')}
          </p>
        </div>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-border bg-panel">
            <table className="w-full min-w-[740px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3">{t('Order / Cinema')}</th>
                  <th className="px-4 py-3">{t('Reason')}</th>
                  <th className="px-4 py-3 text-right">{t('Expected')}</th>
                  <th className="px-4 py-3 text-right">{t('Received')}</th>
                  <th className="px-4 py-3">{t('Status')}</th>
                  <th className="px-4 py-3">{t('Created')}</th>
                  <th className="px-4 py-3 text-right">{t('Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((row) => {
                  const statusMeta = RECONCILIATION_STATUS_META[row.status];
                  const discrepancy = getDiscrepancyInfo(row.expectedAmount, row.receivedAmount);
                  return (
                    <tr key={row.reconciliationId} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3">
                        {row.orderId && row.bookingCode ? (
                          <div>
                            <p className="font-mono font-semibold text-foreground">
                              {row.bookingCode}
                            </p>
                            {row.cinemaName ? (
                              <p className="text-xs text-muted-foreground">{row.cinemaName}</p>
                            ) : null}
                          </div>
                        ) : (
                          <div>
                            <span className="inline-flex rounded-full border border-warning/35 bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning">
                              {t('Unmatched payment')}
                            </span>
                            <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                              {row.reconciliationId.slice(0, 8)}
                            </p>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">
                          {formatReconciliationReason(row.reason, t)}
                        </p>
                        {discrepancy.kind === 'underpaid' ? (
                          <p className="text-xs text-warning">
                            {t('Short by {{amount}}', { amount: formatCurrency(discrepancy.diff) })}
                          </p>
                        ) : discrepancy.kind === 'overpaid' ? (
                          <p className="text-xs text-sky-300">
                            {t('Over by {{amount}}', { amount: formatCurrency(discrepancy.diff) })}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {row.expectedAmount !== null ? formatCurrency(row.expectedAmount) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        {row.receivedAmount !== null ? formatCurrency(row.receivedAmount) : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium',
                            statusMeta.badgeClass,
                          )}
                        >
                          {/* i18n-dynamic */}
                          {t(statusMeta.label)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground tabular-nums">
                        {formatDateMinute(row.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button asChild variant="outline" size="sm">
                          <Link to={`/admin/reconciliations/${row.reconciliationId}`}>
                            {t('Open')}
                          </Link>
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {meta && meta.totalPages > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
              <span>
                {t('Page {{page}} of {{totalPages}} ({{total}} total)', {
                  page: meta.page,
                  totalPages: meta.totalPages,
                  total: meta.total,
                })}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!meta.hasPreviousPage}
                  onClick={() => updateSearch({ page: search.page - 1 })}
                >
                  {t('Previous')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!meta.hasNextPage}
                  onClick={() => updateSearch({ page: search.page + 1 })}
                >
                  {t('Next')}
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
