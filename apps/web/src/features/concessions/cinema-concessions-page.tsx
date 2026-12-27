import { can, type ConcessionType } from '@repo/contracts';
import { useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowLeftIcon,
  Building2Icon,
  EyeIcon,
  LockIcon,
  OctagonXIcon,
  PauseCircleIcon,
  PencilIcon,
  PlayCircleIcon,
  PlusIcon,
  PopcornIcon,
  RotateCwIcon,
  Trash2Icon,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { getGetCinemaQueryKey, useGetCinema } from '@/api/generated/endpoints/cinemas/cinemas';
import {
  getGetCinemaConcessionQueryKey,
  getListCatalogCinemaConcessionsQueryKey,
  getListCinemaConcessionsQueryKey,
  useDeleteCinemaConcession,
  useListCinemaConcessions,
  useUpsertCinemaConcession,
} from '@/api/generated/endpoints/concessions/concessions';
import {
  CinemaAdminStatus,
  ConcessionStatus,
  ErrorCode,
  type CinemaConcession,
} from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DataTable } from '@/components/data-table/data-table';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useSession } from '@/features/auth/session';
import { isUuid } from '@/features/cinemas/cinema.schema';
import { CinemaStatusBadge } from '@/features/cinemas/cinema-status-badge';
import { sanitizeCinemasReturnTo } from '@/features/cinemas/cinemas.search';
import {
  CINEMA_CONCESSIONS_PAGE_SIZE,
  CONCESSION_TYPE_BADGE_STYLES,
  parseCinemaConcessionsPage,
} from '@/features/concessions/cinema-concession.schema';
import { CinemaConcessionFormDialog } from '@/features/concessions/cinema-concession-form-dialog';
import { ConcessionThumbnail } from '@/features/concessions/concession-thumbnail';
import { CONCESSION_TYPE_LABELS } from '@/features/concessions/concessions.search';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';

type PendingAction =
  | { kind: 'pause'; offering: CinemaConcession }
  | { kind: 'activate'; offering: CinemaConcession }
  | { kind: 'remove'; offering: CinemaConcession };

export function CinemaConcessionsPage() {
  const { t } = useTranslation('admin');
  const { id } = useParams();
  const location = useLocation();
  const validId = isUuid(id);
  const returnTo = sanitizeCinemasReturnTo(
    (location.state as { returnTo?: unknown } | null)?.returnTo,
  );

  if (!validId) {
    return (
      <div className="space-y-5">
        <Button asChild variant="ghost" size="sm" className="-ml-2.5 h-8 text-muted-foreground">
          <Link to={returnTo}>
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            {t('Back to cinemas')}
          </Link>
        </Button>
        <div className="rounded-xl border border-border bg-panel p-8 text-center">
          <h1 className="text-lg font-bold text-foreground">{t('Cinema not found')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('This cinema does not exist, was deleted or is outside your assigned scope.')}
          </p>
          <Button asChild variant="outline" className="mt-4">
            <Link to={returnTo}>{t('Return to cinemas')}</Link>
          </Button>
        </div>
      </div>
    );
  }

  // Keying by cinemaId guarantees zero local state or query placeholder leakage when switching cinemas.
  return <CinemaConcessionsContent key={id} cinemaId={id} returnTo={returnTo} />;
}

function CinemaConcessionsContent({ cinemaId, returnTo }: { cinemaId: string; returnTo: string }) {
  const { t } = useTranslation('admin');
  const { user } = useSession();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const pageNumber = parseCinemaConcessionsPage(searchParams);

  const canManage = !!user && can(user.role, 'concessions:manage');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedConcessionId, setSelectedConcessionId] = useState<string | undefined>(undefined);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const cinemaQuery = useGetCinema(cinemaId);
  const isCinemaNotFound =
    cinemaQuery.error instanceof ApiError &&
    (cinemaQuery.error.status === 404 || cinemaQuery.error.code === ErrorCode.CINEMANOT_FOUND);

  // Admin cinema concessions endpoint accepts only pagination params (`page`, `limit`), never `type`.
  const listQuery = useListCinemaConcessions(
    cinemaId,
    { page: pageNumber, limit: CINEMA_CONCESSIONS_PAGE_SIZE },
    {
      query: {
        enabled: !isCinemaNotFound,
        placeholderData: (previousData) =>
          previousData && previousData.data.every((item) => item.cinemaId === cinemaId)
            ? previousData
            : undefined,
      },
    },
  );

  const isOfferingsNotFound =
    listQuery.error instanceof ApiError &&
    (listQuery.error.status === 404 || listQuery.error.code === ErrorCode.CONCESSIONNOT_FOUND);

  const isNotFound = isCinemaNotFound || isOfferingsNotFound;
  const cinema = cinemaQuery.data?.data;
  const isClosed = cinema?.status === CinemaAdminStatus.closed;
  const canEditCinema = canManage && Boolean(cinema) && !isClosed;

  const page = listQuery.data;
  const offerings = page?.data;
  const configuredIds = useMemo(
    () => new Set((offerings ?? []).map((item) => item.concessionId)),
    [offerings],
  );

  const updatePage = (nextPage: number, replace = false) => {
    const next = new URLSearchParams(searchParams);
    if (nextPage <= 1) next.delete('page');
    else next.set('page', String(nextPage));
    setSearchParams(next, { replace });
  };

  useEffect(() => {
    if (
      !listQuery.isPlaceholderData &&
      page !== undefined &&
      pageNumber > Math.max(1, page.meta.totalPages)
    ) {
      updatePage(Math.max(1, page.meta.totalPages), true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageNumber, page]);

  const invalidateCinemaOfferings = () => {
    void queryClient.invalidateQueries({ queryKey: getListCinemaConcessionsQueryKey(cinemaId) });
    void queryClient.invalidateQueries({
      queryKey: getListCatalogCinemaConcessionsQueryKey(cinemaId),
    });
  };

  const upsertMutation = useUpsertCinemaConcession({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(
          getGetCinemaConcessionQueryKey(cinemaId, response.data.concessionId),
          response,
        );
        invalidateCinemaOfferings();
        setActionError(null);
      },
    },
  });

  const deleteMutation = useDeleteCinemaConcession({
    mutation: {
      onSuccess: (_data, variables) => {
        queryClient.removeQueries({
          queryKey: getGetCinemaConcessionQueryKey(variables.id, variables.concessionId),
        });
        invalidateCinemaOfferings();
        setActionError(null);
      },
    },
  });

  const cinemaName = cinema?.name ?? t('this cinema');

  const handleConfirmAction = async () => {
    if (!pendingAction) return;
    const { kind, offering } = pendingAction;
    setActionError(null);

    try {
      if (kind === 'remove') {
        await deleteMutation.mutateAsync({
          id: cinemaId,
          concessionId: offering.concessionId,
        });
        toast.success(
          t('Removed "{{name}}" from {{cinemaName}}', { name: offering.name, cinemaName }),
        );
        return;
      }

      const nextActive = kind === 'activate';
      await upsertMutation.mutateAsync({
        id: cinemaId,
        concessionId: offering.concessionId,
        data: {
          active: nextActive,
          priceOverride: offering.priceOverride,
        },
      });
      toast.success(
        nextActive
          ? t('"{{name}}" is now active at {{cinemaName}}', { name: offering.name, cinemaName })
          : t('Paused "{{name}}" at {{cinemaName}}', { name: offering.name, cinemaName }),
      );
    } catch (error) {
      const message = getErrorMessage(error);
      setActionError(message);
      toast.error(message);
      if (error instanceof ApiError) {
        if (error.code === ErrorCode.CONCESSIONCINEMA_CLOSED) {
          void queryClient.invalidateQueries({ queryKey: getGetCinemaQueryKey(cinemaId) });
          invalidateCinemaOfferings();
        } else if (error.code === ErrorCode.CONCESSIONNOT_FOUND) {
          invalidateCinemaOfferings();
        }
      }
    }
  };

  const columns = useMemo<ColumnDef<CinemaConcession>[]>(() => {
    return [
      {
        accessorKey: 'code',
        enableSorting: false,
        header: t('Code'),
        cell: ({ row }) => (
          <span className="font-mono text-xs whitespace-nowrap">{row.original.code}</span>
        ),
      },
      {
        accessorKey: 'name',
        enableSorting: false,
        header: t('Concession'),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex max-w-60 min-w-40 items-center gap-3">
              <ConcessionThumbnail src={item.imageUrl} alt={item.name} size="table" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-foreground">{item.name}</p>
                {item.description ? (
                  <p className="truncate text-xs text-muted-foreground">{item.description}</p>
                ) : null}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'type',
        enableSorting: false,
        header: t('Type'),
        cell: ({ row }) => {
          const type = row.original.type as ConcessionType;
          return (
            <span
              className={cn(
                'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
                CONCESSION_TYPE_BADGE_STYLES[type],
              )}
            >
              {/* i18n-dynamic */ t(CONCESSION_TYPE_LABELS[type])}
            </span>
          );
        },
      },
      {
        accessorKey: 'catalogPrice',
        enableSorting: false,
        header: t('Catalog price'),
        cell: ({ row }) => (
          <span className="whitespace-nowrap tabular-nums text-muted-foreground">
            {formatCurrency(row.original.catalogPrice)}
          </span>
        ),
      },
      {
        accessorKey: 'effectivePrice',
        enableSorting: false,
        header: t('Cinema price'),
        cell: ({ row }) => {
          const { priceOverride, effectivePrice } = row.original;
          const isOverride = priceOverride !== null;
          return (
            <div className="space-y-0.5 whitespace-nowrap">
              <p className="font-semibold tabular-nums text-foreground">
                {formatCurrency(effectivePrice)}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {isOverride
                  ? priceOverride === 0
                    ? t('Override · Free')
                    : t('Override')
                  : t('Catalog default')}
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: 'active',
        enableSorting: false,
        header: t('Status'),
        cell: ({ row }) => {
          const { active, concessionStatus } = row.original;
          return (
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
                  active
                    ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                    : 'border-border bg-white/5 text-muted-foreground',
                )}
              >
                {active ? t('Active') : t('Inactive')}
              </span>
              {concessionStatus === ConcessionStatus.inactive ? (
                <span className="inline-flex items-center rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-warning">
                  {t('Catalog paused')}
                </span>
              ) : null}
            </div>
          );
        },
      },
      {
        id: 'actions',
        enableSorting: false,
        cell: ({ row }) => {
          const offering = row.original;
          return (
            <div className="flex items-center justify-end gap-1">
              <Button
                variant="ghost"
                size="icon"
                aria-label={
                  canEditCinema
                    ? t('Edit {{name}}', { name: offering.name })
                    : t('View {{name}}', { name: offering.name })
                }
                onClick={() => {
                  setSelectedConcessionId(offering.concessionId);
                  setDialogOpen(true);
                }}
              >
                {canEditCinema ? <PencilIcon className="size-4" /> : <EyeIcon className="size-4" />}
              </Button>
              {canEditCinema ? (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={
                      offering.active
                        ? t('Pause {{name}}', { name: offering.name })
                        : t('Activate {{name}}', { name: offering.name })
                    }
                    onClick={() =>
                      setPendingAction({
                        kind: offering.active ? 'pause' : 'activate',
                        offering,
                      })
                    }
                  >
                    {offering.active ? (
                      <PauseCircleIcon className="size-4" />
                    ) : (
                      <PlayCircleIcon className="size-4" />
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t('Remove {{name}}', { name: offering.name })}
                    onClick={() => setPendingAction({ kind: 'remove', offering })}
                  >
                    <Trash2Icon className="size-4" />
                  </Button>
                </>
              ) : null}
            </div>
          );
        },
      },
    ];
  }, [canEditCinema, t]);

  if (isNotFound) {
    return (
      <div className="space-y-5">
        <Button asChild variant="ghost" size="sm" className="-ml-2.5 h-8 text-muted-foreground">
          <Link to={returnTo}>
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            {t('Back to cinemas')}
          </Link>
        </Button>
        <div className="rounded-xl border border-border bg-panel p-8 text-center">
          <h1 className="text-lg font-bold text-foreground">{t('Cinema not found')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('This cinema does not exist, was deleted or is outside your assigned scope.')}
          </p>
          <Button asChild variant="outline" className="mt-4">
            <Link to={returnTo}>{t('Return to cinemas')}</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Button asChild variant="ghost" size="sm" className="-ml-2.5 h-8 text-muted-foreground">
            <Link to={returnTo}>
              <ArrowLeftIcon className="size-4" aria-hidden="true" />
              {t('Back to cinemas')}
            </Link>
          </Button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-extrabold tracking-tight">
              {cinema
                ? t('{{name}} · Concessions', { name: cinema.name })
                : t('Cinema concessions')}
            </h1>
            {cinema ? <CinemaStatusBadge status={cinema.status} /> : null}
          </div>
          <p className="text-sm text-muted-foreground">
            <Trans
              ns="admin"
              i18nKey="Configure which catalog items are sold at this cinema and optional VND price overrides. Chain-wide catalog prices are managed separately in <catalog>Concessions</catalog>."
              components={{
                catalog: (
                  <Link
                    to="/admin/concessions"
                    className="font-medium text-primary hover:underline"
                  />
                ),
              }}
            />
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to={`/admin/cinemas/${cinemaId}`} state={{ returnTo }}>
              <Building2Icon className="size-4" aria-hidden="true" />
              {t('Cinema details')}
            </Link>
          </Button>
          {canEditCinema ? (
            <Button
              size="sm"
              onClick={() => {
                setSelectedConcessionId(undefined);
                setDialogOpen(true);
              }}
            >
              <PlusIcon className="size-4" aria-hidden="true" />
              {t('Add offering')}
            </Button>
          ) : null}
        </div>
      </div>

      {cinemaQuery.isPending ? (
        <Skeleton
          className="h-14 w-full rounded-xl"
          role="status"
          aria-busy="true"
          aria-label={t('Loading cinema')}
        />
      ) : cinemaQuery.isError ? (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-error">
            <span>{getErrorMessage(cinemaQuery.error)}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={cinemaQuery.isFetching}
              onClick={() => void cinemaQuery.refetch()}
            >
              <RotateCwIcon className="size-3.5" aria-hidden="true" />
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {isClosed ? (
        <Alert>
          <LockIcon aria-hidden="true" />
          <AlertDescription>
            {t(
              'This cinema is permanently closed. Concession offerings are read-only and cannot be modified.',
            )}
          </AlertDescription>
        </Alert>
      ) : !canManage && cinema ? (
        <Alert>
          <PopcornIcon aria-hidden="true" />
          <AlertDescription>
            {t(
              'Read-only view. Only administrators can add, update or remove cinema concession offerings.',
            )}
          </AlertDescription>
        </Alert>
      ) : null}

      {actionError ? (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="text-error">{actionError}</AlertDescription>
        </Alert>
      ) : null}

      <DataTable
        columns={columns}
        data={page?.data}
        label={t('Cinema concessions')}
        isLoading={listQuery.isLoading}
        error={listQuery.error}
        onRetry={() => void listQuery.refetch()}
        emptyMessage={t('No concessions configured for this cinema yet.')}
        pagination={{ pageIndex: pageNumber - 1, pageSize: CINEMA_CONCESSIONS_PAGE_SIZE }}
        onPaginationChange={(p) => updatePage(p.pageIndex + 1)}
        rowCount={page?.meta.total ?? 0}
        getRowId={(row) => row.concessionId}
      />

      {cinema ? (
        <CinemaConcessionFormDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          cinemaId={cinemaId}
          cinemaName={cinema.name}
          concessionId={selectedConcessionId}
          configuredIds={configuredIds}
          readOnly={!canEditCinema}
          onEditConcession={setSelectedConcessionId}
        />
      ) : null}

      <ConfirmDialog
        open={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open) setPendingAction(null);
        }}
        variant={pendingAction?.kind === 'remove' ? 'destructive' : 'default'}
        title={
          pendingAction?.kind === 'pause'
            ? t('Pause "{{name}}" at {{cinemaName}}?', {
                name: pendingAction.offering.name,
                cinemaName,
              })
            : pendingAction?.kind === 'activate'
              ? t('Activate "{{name}}" at {{cinemaName}}?', {
                  name: pendingAction.offering.name,
                  cinemaName,
                })
              : pendingAction
                ? t('Remove "{{name}}" from {{cinemaName}}?', {
                    name: pendingAction.offering.name,
                    cinemaName,
                  })
                : ''
        }
        description={
          pendingAction?.kind === 'pause'
            ? t(
                'Pausing stops sales of this offering at this cinema while keeping its custom price configuration.',
              )
            : pendingAction?.kind === 'activate'
              ? t(
                  'This offering will be available for sale at this cinema again (provided the catalog concession is active).',
                )
              : pendingAction
                ? t(
                    "This removes only this cinema's offering link and price override. The catalog concession ({{code}}) stays intact for other cinemas.",
                    { code: pendingAction.offering.code },
                  )
                : ''
        }
        confirmLabel={
          pendingAction?.kind === 'pause'
            ? t('Pause offering')
            : pendingAction?.kind === 'activate'
              ? t('Activate offering')
              : t('Remove offering')
        }
        onConfirm={handleConfirmAction}
      />
    </div>
  );
}
