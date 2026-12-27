import { can } from '@repo/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon, OctagonXIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import {
  getGetShowtimeQueryKey,
  getListShowtimesQueryKey,
  getPreviewShowtimePricesQueryKey,
  useDeleteShowtime,
  useGetShowtime,
  usePreviewShowtimePrices,
  usePublishShowtime,
} from '@/api/generated/endpoints/showtimes/showtimes';
import { ErrorCode, type ShowtimeSchedule } from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useSession } from '@/features/auth/session';
import { isUuid } from '@/features/cinemas/cinema.schema';
import { CancelShowtimeDialog } from '@/features/showtimes-admin/cancel-showtime-dialog';
import { formatScreeningDateTime } from '@/features/showtimes-admin/format';
import { availableActions } from '@/features/showtimes-admin/showtime-actions';
import { ShowtimeFormDialog } from '@/features/showtimes-admin/showtime-form-dialog';
import { SalesWindowDialog } from '@/features/showtimes-admin/sales-window-dialog';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatScreeningVersion, formatTime } from '@/lib/format';

const STATUS_STYLES: Record<ShowtimeSchedule['status'], { label: string; className: string }> = {
  draft: {
    label: tKey('Draft', 'admin'),
    className: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  },
  published: {
    label: tKey('Published', 'admin'),
    className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  cancelled: {
    label: tKey('Cancelled', 'admin'),
    className: 'border-border bg-white/5 text-muted-foreground',
  },
};

const PHASE_LABELS: Record<string, string> = {
  draft: tKey('Draft', 'admin'),
  scheduled: tKey('Scheduled', 'admin'),
  started: tKey('Started', 'admin'),
  completed: tKey('Completed', 'admin'),
  cancelled: tKey('Cancelled', 'admin'),
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm">{children}</dd>
    </div>
  );
}

function PricePreview({ showtime }: { showtime: ShowtimeSchedule }) {
  const { t } = useTranslation('admin');
  const pricesQuery = usePreviewShowtimePrices(showtime.id);
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold">{t('Ticket prices')}</h2>
      {pricesQuery.isPending ? (
        <Skeleton className="h-24 w-full rounded-xl" />
      ) : pricesQuery.error instanceof ApiError &&
        pricesQuery.error.code === ErrorCode.PRICINGNO_MATCH ? (
        <Alert>
          <AlertDescription>
            {t(
              'No base price matches this screening. Publishing will fail until a price list covers it.',
            )}
          </AlertDescription>
        </Alert>
      ) : pricesQuery.isError ? (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="flex items-center justify-between gap-3 text-error">
            <span>{getErrorMessage(pricesQuery.error)}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={pricesQuery.isFetching}
              onClick={() => void pricesQuery.refetch()}
            >
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Seat type')}</TableHead>
                <TableHead className="text-right">{t('Price')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(pricesQuery.data?.data.prices ?? []).map((p) => (
                <TableRow key={p.seatTypeCode}>
                  <TableCell>{p.seatTypeCode}</TableCell>
                  <TableCell className="text-right">{formatCurrency(p.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}

type PendingAction = 'edit' | 'salesWindow' | 'cancel' | 'publish' | 'delete';

export function ShowtimeDetailPage() {
  const { t } = useTranslation('admin');
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useSession();
  const queryClient = useQueryClient();
  const canManage = !!user && can(user.role, 'showtimes:manage');
  const [action, setAction] = useState<PendingAction | null>(null);

  const returnTo =
    typeof (location.state as { returnTo?: unknown } | null)?.returnTo === 'string' &&
    (location.state as { returnTo: string }).returnTo.startsWith('/admin/showtimes')
      ? (location.state as { returnTo: string }).returnTo
      : '/admin/showtimes';

  const validId = isUuid(id);
  const showtimeQuery = useGetShowtime(validId ? id : '', { query: { enabled: validId } });
  const isNotFound =
    !validId ||
    (showtimeQuery.error instanceof ApiError &&
      (showtimeQuery.error.status === 404 ||
        showtimeQuery.error.code === ErrorCode.SHOWTIMENOT_FOUND));
  const showtime = showtimeQuery.data?.data;

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: getListShowtimesQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getGetShowtimeQueryKey(validId ? id : '') });
    void queryClient.invalidateQueries({
      queryKey: getPreviewShowtimePricesQueryKey(validId ? id : ''),
    });
  };

  const publishMutation = usePublishShowtime({
    mutation: {
      onSuccess: (res) => {
        toast.success(
          res.data.salesOpenAt
            ? t('Screening published. Sales open at {{salesOpenAt}}', {
                salesOpenAt: formatScreeningDateTime(res.data.salesOpenAt),
              })
            : t('Screening published'),
        );
        invalidate();
      },
      onError: (error) => {
        toast.error(getErrorMessage(error));
        invalidate();
      },
    },
  });
  const deleteMutation = useDeleteShowtime({
    mutation: {
      onSuccess: () => {
        toast.success(t('Draft screening deleted'));
        void queryClient.invalidateQueries({ queryKey: getListShowtimesQueryKey() });
        navigate(returnTo);
      },
      onError: (error) => toast.error(getErrorMessage(error)),
    },
  });

  const confirmAction = async () => {
    if (!showtime || !action) return;
    try {
      if (action === 'publish') {
        if (!availableActions(showtime).includes('publish')) {
          toast.error(t('This screening can no longer be published. Check its start time.'));
          invalidate();
          return;
        }
        await publishMutation.mutateAsync({ id: showtime.id });
      } else if (action === 'delete') {
        await deleteMutation.mutateAsync({ id: showtime.id });
      }
    } catch {
      // onError already toasted; keep the dialog open via rejection.
      throw new Error('handled');
    }
  };

  const actions = showtime && canManage ? availableActions(showtime) : [];

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <Button asChild variant="ghost" size="sm" className="-ml-2.5 h-8 text-muted-foreground">
          <Link to={returnTo}>
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            {t('Back to showtimes')}
          </Link>
        </Button>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-extrabold tracking-tight">
            {showtime ? showtime.movie.title : t('Screening')}
          </h1>
          {showtime && (
            <span
              className={cn(
                'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                STATUS_STYLES[showtime.status].className,
              )}
            >
              {t(STATUS_STYLES[showtime.status].label)}
            </span>
          )}
          {showtime && (
            <span className="text-sm text-muted-foreground">
              {t(PHASE_LABELS[showtime.phase] ?? showtime.phase)}
            </span>
          )}
        </div>
      </div>

      {isNotFound ? (
        <div className="rounded-xl border border-border bg-panel p-8 text-center">
          <h2 className="text-lg font-bold text-foreground">{t('Screening not found')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('This screening does not exist or is outside your assigned scope.')}
          </p>
          <Button asChild variant="outline" className="mt-4">
            <Link to="/admin/showtimes">{t('Return to showtimes')}</Link>
          </Button>
        </div>
      ) : showtimeQuery.isPending ? (
        <div
          role="status"
          aria-busy="true"
          aria-label={t('Loading screening')}
          className="space-y-4"
        >
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      ) : showtimeQuery.isError ? (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-error">
            <span>{getErrorMessage(showtimeQuery.error)}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={showtimeQuery.isFetching}
              onClick={() => void showtimeQuery.refetch()}
            >
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : showtime ? (
        <>
          {actions.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {actions.includes('edit') && (
                <Button variant="outline" size="sm" onClick={() => setAction('edit')}>
                  {t('Edit')}
                </Button>
              )}
              {actions.includes('publish') && (
                <Button size="sm" onClick={() => setAction('publish')}>
                  {t('Publish')}
                </Button>
              )}
              {actions.includes('salesWindow') && (
                <Button variant="outline" size="sm" onClick={() => setAction('salesWindow')}>
                  {t('Change sales opening')}
                </Button>
              )}
              {actions.includes('cancel') && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-error"
                  onClick={() => setAction('cancel')}
                >
                  {t('Cancel screening')}
                </Button>
              )}
              {actions.includes('delete') && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-error"
                  onClick={() => setAction('delete')}
                >
                  {t('Delete')}
                </Button>
              )}
            </div>
          )}

          <section className="rounded-xl border border-border bg-panel p-5">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
              <Field label={t('Cinema')}>{showtime.cinema.name}</Field>
              <Field label={t('Room')}>
                {t('{{name}} · Layout v{{layoutVersion}}', {
                  name: showtime.room.name,
                  layoutVersion: showtime.layoutVersion,
                })}
              </Field>
              <Field label={t('Version')}>{formatScreeningVersion(showtime.version)}</Field>
              <Field label={t('Business date')}>{formatDate(showtime.showDate)}</Field>
              <Field label={t('Start')}>{formatScreeningDateTime(showtime.startAt)}</Field>
              <Field label={t('End')}>{formatTime(showtime.endAt)}</Field>
              <Field label={t('Cleanup until')}>{formatTime(showtime.blockedUntil)}</Field>
              <Field label={t('Preroll')}>
                {t('{{minutes}} min', { minutes: showtime.prerollMinutes })}
              </Field>
              <Field label={t('Duration')}>
                {t('{{minutes}} min', { minutes: showtime.durationMinutes })}
              </Field>
              <Field label={t('Phase')}>{t(PHASE_LABELS[showtime.phase] ?? showtime.phase)}</Field>
              <Field label={t('Sales open')}>
                {showtime.salesOpenAt
                  ? formatScreeningDateTime(showtime.salesOpenAt)
                  : t('Default (05:00 three days before)')}
              </Field>
              <Field label={t('Sales close')}>
                {formatScreeningDateTime(showtime.salesCloseAt)}
              </Field>
              <Field label={t('On sale')}>{showtime.isOnSale ? t('Yes') : t('No')}</Field>
              <Field label={t('Published at')}>
                {showtime.publishedAt ? formatScreeningDateTime(showtime.publishedAt) : '—'}
              </Field>
              {showtime.status === 'cancelled' && (
                <>
                  <Field label={t('Cancelled at')}>
                    {showtime.cancelledAt ? formatScreeningDateTime(showtime.cancelledAt) : '—'}
                  </Field>
                  <Field label={t('Cancel reason')}>
                    {showtime.cancelReason ? t(showtime.cancelReason) : '—'}
                  </Field>
                  {showtime.cancelNote && (
                    <Field label={t('Cancel note')}>{showtime.cancelNote}</Field>
                  )}
                </>
              )}
            </dl>
          </section>

          <PricePreview showtime={showtime} />
        </>
      ) : null}

      {showtime && (
        <>
          {action === 'edit' && (
            <ShowtimeFormDialog
              open
              showtime={showtime}
              movieTitle={showtime.movie.title}
              onOpenChange={(o) => {
                if (!o) setAction(null);
              }}
            />
          )}
          {action === 'salesWindow' && (
            <SalesWindowDialog
              open
              showtime={showtime}
              onOpenChange={(o) => {
                if (!o) setAction(null);
              }}
            />
          )}
          {action === 'cancel' && (
            <CancelShowtimeDialog
              open
              showtime={showtime}
              onOpenChange={(o) => {
                if (!o) setAction(null);
              }}
            />
          )}
          <ConfirmDialog
            open={action === 'publish' || action === 'delete'}
            onOpenChange={(o) => {
              if (!o) setAction(null);
            }}
            variant={action === 'delete' ? 'destructive' : 'default'}
            title={action === 'publish' ? t('Publish this screening?') : t('Delete this draft?')}
            description={
              action === 'publish'
                ? showtime.salesOpenAt
                  ? t('Sales open at {{salesOpenAt}}.', {
                      salesOpenAt: formatScreeningDateTime(showtime.salesOpenAt),
                    })
                  : t(
                      'No sales opening is set. The server applies its default (05:00 three days before the business date).',
                    )
                : t('This cannot be undone.')
            }
            confirmLabel={action === 'publish' ? t('Publish') : t('Delete')}
            onConfirm={confirmAction}
          />
        </>
      )}
    </div>
  );
}
