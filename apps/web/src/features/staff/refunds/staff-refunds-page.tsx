import { REFUND_SOURCES, REFUND_STATUSES } from '@repo/contracts';
import { AlertCircleIcon, RefreshCwIcon, SearchIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useSearchParams } from 'react-router';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { useListAdminRefunds } from '@/api/generated/endpoints/refunds/refunds';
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
import { useSession } from '@/features/auth/session';
import { getBankName } from '@/features/bookings/booking.helpers';
import { useWorkingCinema } from '@/features/staff/use-working-cinema';
import { NoCinemaAssigned, WorkingCinemaSelect } from '@/features/staff/working-cinema';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDateMinute } from '@/lib/format';
import {
  buildListAdminRefundsParams,
  parseRefundsSearch,
  REFUND_SOURCE_META,
  REFUND_STATUS_META,
  type SourceFilter,
  type StatusFilter,
} from './refunds.helpers';

export function StaffRefundsPage() {
  const { t } = useTranslation('staff');
  const { user } = useSession();
  const { working, cinemaId, cinemaName } = useWorkingCinema();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const isAdmin = user?.role === 'admin';

  const search = parseRefundsSearch(searchParams);
  const [queryInput, setQueryInput] = useState(search.q);

  const apiParams = buildListAdminRefundsParams(search, cinemaId, isAdmin);
  const refundsQuery = useListAdminRefunds(apiParams, {
    query: {
      enabled: working.mode !== 'missing',
    },
  });

  const updateSearch = (
    patch: Partial<{ status: StatusFilter; source: SourceFilter; q: string; page: number }>,
  ) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (patch.status !== undefined) {
          if (patch.status === 'requested') next.delete('status');
          else next.set('status', patch.status);
        }
        if (patch.source !== undefined) {
          if (patch.source === 'all') next.delete('source');
          else next.set('source', patch.source);
        }
        if (patch.q !== undefined) {
          const trimmed = patch.q.trim();
          if (trimmed) next.set('q', trimmed);
          else next.delete('q');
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

  if (working.mode === 'missing') {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">{t('Refunds')}</h1>
        <NoCinemaAssigned />
      </div>
    );
  }

  const rows = refundsQuery.data?.data ?? [];
  const meta = refundsQuery.data?.meta;
  const isForbidden = refundsQuery.error instanceof ApiError && refundsQuery.error.status === 403;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">{t('Refunds')}</h1>
          {isAdmin ? (
            <WorkingCinemaSelect />
          ) : cinemaName ? (
            <span className="text-sm text-muted-foreground">
              {t('at {{name}}', { name: cinemaName })}
            </span>
          ) : null}
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void refundsQuery.refetch()}
          disabled={refundsQuery.isFetching}
        >
          <RefreshCwIcon
            className={cn('mr-1.5 size-4', refundsQuery.isFetching && 'animate-spin')}
            aria-hidden="true"
          />
          {t('Refresh')}
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="refunds-status">{t('Status')}</Label>
          <Select
            value={search.status}
            onValueChange={(value) => updateSearch({ status: value as StatusFilter })}
          >
            <SelectTrigger id="refunds-status" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('All statuses')}</SelectItem>
              {REFUND_STATUSES.map((status) => (
                <SelectItem key={status} value={status}>
                  {/* i18n-dynamic */}
                  {t(REFUND_STATUS_META[status].label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="refunds-source">{t('Source')}</Label>
          <Select
            value={search.source}
            onValueChange={(value) => updateSearch({ source: value as SourceFilter })}
          >
            <SelectTrigger id="refunds-source" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('All sources')}</SelectItem>
              {REFUND_SOURCES.map((source) => (
                <SelectItem key={source} value={source}>
                  {/* i18n-dynamic */}
                  {t(REFUND_SOURCE_META[source].label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <form
          className="flex flex-1 flex-wrap items-end gap-2 sm:max-w-sm"
          onSubmit={(e) => {
            e.preventDefault();
            updateSearch({ q: queryInput });
          }}
        >
          <div className="grid min-w-44 flex-1 gap-1.5">
            <Label htmlFor="refunds-search">{t('Booking code')}</Label>
            <Input
              id="refunds-search"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder={t('e.g. K7M2P9XQ4T')}
              autoComplete="off"
            />
          </div>
          <Button type="submit" size="sm" className="h-10">
            <SearchIcon className="mr-1.5 size-4" aria-hidden="true" />
            {t('Search')}
          </Button>
          {search.q ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-10"
              onClick={() => {
                setQueryInput('');
                updateSearch({ q: '' });
              }}
            >
              {t('Clear')}
            </Button>
          ) : null}
        </form>
      </div>

      {refundsQuery.isPending ? (
        <div role="status" className="space-y-3" aria-label={t('Loading refunds')}>
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
        </div>
      ) : isForbidden ? (
        <Alert variant="error">
          <AlertCircleIcon aria-hidden="true" />
          <AlertTitle>{t('Access denied')}</AlertTitle>
          <AlertDescription>
            {t('You do not have permission to view or process refund requests.')}
          </AlertDescription>
        </Alert>
      ) : refundsQuery.isError ? (
        <Alert variant="error">
          <AlertCircleIcon aria-hidden="true" />
          <AlertTitle>{t('Could not load refunds')}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>{getErrorMessage(refundsQuery.error)}</span>
            <Button variant="outline" size="sm" onClick={() => void refundsQuery.refetch()}>
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-border bg-panel p-8 text-center">
          <p className="text-sm font-medium text-foreground">{t('No refund requests found')}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {search.q || search.source !== 'all' || search.status !== 'requested'
              ? t('Try adjusting your filters or clearing the booking code search.')
              : t('There are currently no refund requests waiting for transfer.')}
          </p>
          {search.page > 1 && (
            <Button
              variant="outline"
              size="sm"
              className="mt-4"
              onClick={() => updateSearch({ page: 1 })}
            >
              {t('Go to first page')}
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-border bg-panel">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3">{t('Booking')}</th>
                  <th className="px-4 py-3">{t('Source')}</th>
                  <th className="px-4 py-3">{t('Amount')}</th>
                  <th className="px-4 py-3">{t('Account')}</th>
                  <th className="px-4 py-3">{t('Status')}</th>
                  <th className="px-4 py-3">{t('Created')}</th>
                  <th className="px-4 py-3 text-right">{t('Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((row) => {
                  const statusMeta = REFUND_STATUS_META[row.status];
                  const sourceMeta = REFUND_SOURCE_META[row.source];
                  return (
                    <tr key={row.refundId} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3">
                        <p className="font-mono font-semibold text-foreground">{row.bookingCode}</p>
                        <p className="text-xs text-muted-foreground">{row.cinemaName}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
                            sourceMeta.badgeClass,
                          )}
                        >
                          {/* i18n-dynamic */}
                          {t(sourceMeta.label)}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-semibold tabular-nums">
                        {formatCurrency(row.amount)}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {row.bankBin && row.accountNumberMasked ? (
                          <div>
                            <p className="font-medium text-foreground">
                              {getBankName(row.bankBin)}
                            </p>
                            <p className="font-mono text-muted-foreground">
                              {row.accountNumberMasked}
                            </p>
                          </div>
                        ) : (
                          <span className="text-muted-foreground">{t('Not provided')}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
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
                          <Link
                            to={`/staff/refunds/${row.refundId}`}
                            state={{ listSearch: location.search }}
                            aria-label={t('Open refund for {{code}}', { code: row.bookingCode })}
                          >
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
