import { can } from '@repo/contracts';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import {
  BanIcon,
  DoorOpenIcon,
  EyeIcon,
  OctagonXIcon,
  PauseCircleIcon,
  PencilIcon,
  PlayCircleIcon,
  PlusIcon,
  PopcornIcon,
  Trash2Icon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import {
  getGetCinemaQueryKey,
  getListCatalogCinemasQueryKey,
  getListCinemasQueryKey,
  useDeleteCinema,
  useListCinemas,
  useUpdateCinema,
} from '@/api/generated/endpoints/cinemas/cinemas';
import {
  CinemaAdminStatus,
  ErrorCode,
  ListCinemasStatus,
  type CinemaAdmin,
} from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableColumnHeader } from '@/components/data-table/data-table-column-header';
import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { useSession } from '@/features/auth/session';
import { CinemaFormDialog } from '@/features/cinemas/cinema-form-dialog';
import { CinemaStatusBadge } from '@/features/cinemas/cinema-status-badge';
import {
  DEFAULT_CINEMA_SORT,
  extractAdminProvinces,
  PAGE_SIZE,
  parseCinemasParams,
  PROVINCE_LOOKUP_LIMIT,
  serializeCinemasParams,
  toListCinemasParams,
  type CinemaSortField,
} from '@/features/cinemas/cinemas.search';
import { formatDate } from '@/lib/format';

const ALL = '__all__';

type PendingAction =
  | { kind: 'activate'; cinema: CinemaAdmin }
  | { kind: 'deactivate'; cinema: CinemaAdmin }
  | { kind: 'close'; cinema: CinemaAdmin }
  | { kind: 'delete'; cinema: CinemaAdmin };

export function CinemasPage() {
  const { t } = useTranslation('admin');
  const { user } = useSession();
  const queryClient = useQueryClient();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = useMemo(() => parseCinemasParams(searchParams), [searchParams]);
  const apiParams = useMemo(() => toListCinemasParams(query), [query]);
  const canManage = !!user && can(user.role, 'cinemas:manage');
  const canReadConcessions = !!user && can(user.role, 'concessions:read');

  const [searchInput, setSearchInput] = useState(query.q ?? '');
  const [createOpen, setCreateOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const returnTo = `${location.pathname}${location.search}`;

  const update = (patch: Partial<typeof query>, replace = false) => {
    const draftQ = searchInput.trim() || undefined;
    const merged = {
      ...query,
      q: 'q' in patch ? patch.q : draftQ,
      ...patch,
    };
    setSearchParams(serializeCinemasParams(merged), { replace });
  };

  // Always keep a ref to the latest URL params so debounced search merges safely.
  const searchParamsRef = useRef(searchParams);
  useEffect(() => {
    searchParamsRef.current = searchParams;
  }, [searchParams]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmedQ = searchInput.trim();
      const latest = parseCinemasParams(searchParamsRef.current);
      if (trimmedQ === (latest.q ?? '')) return;
      setSearchParams(
        serializeCinemasParams({
          ...latest,
          q: trimmedQ || undefined,
          page: 1,
        }),
        { replace: true },
      );
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  // Sync external URL changes (Back/Forward, Clear filters) back into search input.
  const [lastQ, setLastQ] = useState(query.q ?? '');
  if ((query.q ?? '') !== lastQ) {
    setLastQ(query.q ?? '');
    if (searchInput.trim() !== (query.q ?? '')) setSearchInput(query.q ?? '');
  }

  const listQuery = useListCinemas(apiParams, {
    query: { placeholderData: keepPreviousData },
  });
  const page = listQuery.data;

  // Separate cached lookup to populate exact province names for the Select filter.
  const provincesQuery = useListCinemas(
    { page: 1, limit: PROVINCE_LOOKUP_LIMIT },
    { query: { staleTime: 5 * 60_000 } },
  );
  const provinces = useMemo(
    () => extractAdminProvinces(provincesQuery.data?.data ?? page?.data ?? [], query.province),
    [provincesQuery.data?.data, page?.data, query.province],
  );

  const invalidateCinemas = () => {
    void queryClient.invalidateQueries({ queryKey: getListCinemasQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getListCatalogCinemasQueryKey() });
  };

  const updateMutation = useUpdateCinema({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(getGetCinemaQueryKey(response.data.id), response);
        invalidateCinemas();
        setActionError(null);
      },
    },
  });

  const deleteMutation = useDeleteCinema({
    mutation: {
      onSuccess: (_data, variables) => {
        queryClient.removeQueries({ queryKey: getGetCinemaQueryKey(variables.id) });
        invalidateCinemas();
        setActionError(null);
        toast.success(t('Draft cinema deleted'));
      },
    },
  });

  // Replace out-of-range page numbers (e.g. after deleting the last row on a page).
  useEffect(() => {
    if (
      !listQuery.isPlaceholderData &&
      page !== undefined &&
      query.page > Math.max(1, page.meta.totalPages)
    ) {
      update({ page: Math.max(1, page.meta.totalPages) }, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.page, page]);

  const hasFilters = !!query.q || query.status !== undefined || !!query.province;

  const handleConfirmAction = async () => {
    if (!pendingAction) return;
    const { kind, cinema } = pendingAction;
    try {
      if (kind === 'delete') {
        await deleteMutation.mutateAsync({ id: cinema.id });
        return;
      }
      const nextStatus =
        kind === 'activate'
          ? CinemaAdminStatus.active
          : kind === 'deactivate'
            ? CinemaAdminStatus.inactive
            : CinemaAdminStatus.closed;
      await updateMutation.mutateAsync({ id: cinema.id, data: { status: nextStatus } });
      toast.success(
        kind === 'activate'
          ? t('"{{name}}" is now active', { name: cinema.name })
          : kind === 'deactivate'
            ? t('"{{name}}" deactivated', { name: cinema.name })
            : t('"{{name}}" permanently closed', { name: cinema.name }),
      );
    } catch (error) {
      let message = getErrorMessage(error);
      if (error instanceof ApiError) {
        if (error.code === ErrorCode.CINEMASCHEDULED) {
          message =
            kind === 'deactivate'
              ? t(
                  'Cannot deactivate "{{name}}" while running or upcoming screenings exist. Cancel or finish those screenings first.',
                  { name: cinema.name },
                )
              : t(
                  'Cannot close "{{name}}" while running or upcoming screenings exist. Cancel or finish those screenings first.',
                  { name: cinema.name },
                );
        } else if (error.code === ErrorCode.CINEMAIN_USE) {
          message =
            kind === 'close'
              ? t(
                  'Cannot close "{{name}}" while employees are still assigned to it. Reassign those employees first.',
                  { name: cinema.name },
                )
              : t(
                  'Cannot delete "{{name}}" while rooms, assigned employees, screenings or related records reference it.',
                  { name: cinema.name },
                );
        } else if (error.code === ErrorCode.CINEMANOT_FOUND) {
          invalidateCinemas();
        }
      }
      setActionError(message);
      toast.error(message);
    }
  };

  const columns = useMemo<ColumnDef<CinemaAdmin>[]>(() => {
    return [
      {
        accessorKey: 'name',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Cinema')} />,
        cell: ({ row }) => {
          const cinema = row.original;
          return (
            <div className="min-w-44">
              <Link
                to={`/admin/cinemas/${cinema.id}`}
                state={{ returnTo }}
                className="font-semibold text-foreground hover:text-primary hover:underline"
              >
                {cinema.name}
              </Link>
              <p className="font-mono text-xs text-muted-foreground">{cinema.slug}</p>
            </div>
          );
        },
      },
      {
        accessorKey: 'status',
        enableSorting: false,
        header: t('Status'),
        cell: ({ row }) => <CinemaStatusBadge status={row.original.status} />,
      },
      {
        accessorKey: 'province',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Location')} />,
        cell: ({ row }) => {
          const { streetAddress, ward, province } = row.original;
          return (
            <div className="min-w-52">
              <p className="font-medium text-foreground">{province}</p>
              <p className="truncate text-xs text-muted-foreground">
                {streetAddress}, {ward}
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: 'phone',
        enableSorting: false,
        header: t('Phone'),
        cell: ({ row }) =>
          row.original.phone ? (
            <span className="whitespace-nowrap">{row.original.phone}</span>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
      },
      {
        accessorKey: 'createdAt',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Created')} />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap">{formatDate(row.original.createdAt)}</span>
        ),
      },
      {
        id: 'actions',
        enableSorting: false,
        cell: ({ row }) => {
          const cinema = row.original;
          const isClosed = cinema.status === CinemaAdminStatus.closed;
          return (
            <div className="flex items-center justify-end gap-1">
              <Button
                asChild
                variant="ghost"
                size="icon"
                aria-label={t('Manage rooms for {{name}}', { name: cinema.name })}
              >
                <Link to={`/admin/cinemas/${cinema.id}/rooms`}>
                  <DoorOpenIcon className="size-4" />
                </Link>
              </Button>
              {canReadConcessions ? (
                <Button
                  asChild
                  variant="ghost"
                  size="icon"
                  aria-label={t('Configure concessions for {{name}}', { name: cinema.name })}
                >
                  <Link to={`/admin/cinemas/${cinema.id}/concessions`} state={{ returnTo }}>
                    <PopcornIcon className="size-4" />
                  </Link>
                </Button>
              ) : null}
              <Button
                asChild
                variant="ghost"
                size="icon"
                aria-label={
                  canManage && !isClosed
                    ? t('Edit {{name}}', { name: cinema.name })
                    : t('View {{name}}', { name: cinema.name })
                }
              >
                <Link to={`/admin/cinemas/${cinema.id}`} state={{ returnTo }}>
                  {canManage && !isClosed ? (
                    <PencilIcon className="size-4" />
                  ) : (
                    <EyeIcon className="size-4" />
                  )}
                </Link>
              </Button>
              {canManage &&
              (cinema.status === CinemaAdminStatus.draft ||
                cinema.status === CinemaAdminStatus.inactive) ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('Activate {{name}}', { name: cinema.name })}
                  onClick={() => setPendingAction({ kind: 'activate', cinema })}
                >
                  <PlayCircleIcon className="size-4" />
                </Button>
              ) : null}
              {canManage && cinema.status === CinemaAdminStatus.active ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('Deactivate {{name}}', { name: cinema.name })}
                  onClick={() => setPendingAction({ kind: 'deactivate', cinema })}
                >
                  <PauseCircleIcon className="size-4" />
                </Button>
              ) : null}
              {canManage && cinema.status === CinemaAdminStatus.inactive ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('Close {{name}}', { name: cinema.name })}
                  onClick={() => setPendingAction({ kind: 'close', cinema })}
                >
                  <BanIcon className="size-4" />
                </Button>
              ) : null}
              {canManage && cinema.status === CinemaAdminStatus.draft ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('Delete {{name}}', { name: cinema.name })}
                  onClick={() => setPendingAction({ kind: 'delete', cinema })}
                >
                  <Trash2Icon className="size-4" />
                </Button>
              ) : null}
            </div>
          );
        },
      },
    ];
  }, [canManage, canReadConcessions, returnTo, t]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">{t('Cinemas')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Manage cinema locations, operational status and access each cinema's rooms.")}
          </p>
        </div>
        {canManage ? (
          <Button onClick={() => setCreateOpen(true)}>
            <PlusIcon className="size-4" aria-hidden="true" />
            {t('New cinema')}
          </Button>
        ) : null}
      </div>

      {actionError ? (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="text-error">{actionError}</AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="cinemas-search" className="text-xs">
            {t('Search')}
          </Label>
          <Input
            id="cinemas-search"
            placeholder={t('Name, slug or address…')}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="w-60"
          />
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="cinemas-status" className="text-xs">
            {t('Status')}
          </Label>
          <Select
            value={query.status ?? ALL}
            onValueChange={(v) =>
              update({ status: v === ALL ? undefined : (v as ListCinemasStatus), page: 1 }, true)
            }
          >
            <SelectTrigger id="cinemas-status" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('All statuses')}</SelectItem>
              <SelectItem value={ListCinemasStatus.draft}>{t('Draft')}</SelectItem>
              <SelectItem value={ListCinemasStatus.active}>{t('Active')}</SelectItem>
              <SelectItem value={ListCinemasStatus.inactive}>{t('Inactive')}</SelectItem>
              <SelectItem value={ListCinemasStatus.closed}>{t('Closed')}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="cinemas-province" className="text-xs">
            {t('Province / City')}
          </Label>
          <Select
            value={query.province ?? ALL}
            onValueChange={(v) => update({ province: v === ALL ? undefined : v, page: 1 }, true)}
          >
            <SelectTrigger id="cinemas-province" className="w-48">
              <SelectValue placeholder={t('All provinces')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('All provinces')}</SelectItem>
              {provinces.map((province) => (
                <SelectItem key={province} value={province}>
                  {province}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {hasFilters ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearchInput('');
              update({ q: undefined, status: undefined, province: undefined, page: 1 }, true);
            }}
          >
            {t('Clear filters')}
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={page?.data}
        label={t('Cinemas')}
        isLoading={listQuery.isLoading}
        error={listQuery.error}
        onRetry={() => void listQuery.refetch()}
        emptyMessage={hasFilters ? t('No cinemas match your filters.') : t('No cinemas yet.')}
        sorting={[{ id: query.sort.id, desc: query.sort.desc }]}
        onSortingChange={(sorting: SortingState) => {
          const next = sorting[0]
            ? { id: sorting[0].id as CinemaSortField, desc: sorting[0].desc }
            : DEFAULT_CINEMA_SORT;
          update({ sort: next, page: 1 });
        }}
        pagination={{ pageIndex: query.page - 1, pageSize: PAGE_SIZE }}
        onPaginationChange={(p) => update({ page: p.pageIndex + 1 })}
        rowCount={page?.meta.total ?? 0}
        getRowId={(row) => row.id}
      />

      <CinemaFormDialog open={createOpen} onOpenChange={setCreateOpen} />

      <ConfirmDialog
        open={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open) setPendingAction(null);
        }}
        variant={
          pendingAction?.kind === 'close' || pendingAction?.kind === 'delete'
            ? 'destructive'
            : 'default'
        }
        title={
          pendingAction?.kind === 'activate'
            ? t('Activate "{{name}}"?', { name: pendingAction.cinema.name })
            : pendingAction?.kind === 'deactivate'
              ? t('Deactivate "{{name}}"?', { name: pendingAction.cinema.name })
              : pendingAction?.kind === 'close'
                ? t('Permanently close "{{name}}"?', { name: pendingAction.cinema.name })
                : pendingAction
                  ? t('Delete draft "{{name}}"?', { name: pendingAction.cinema.name })
                  : ''
        }
        description={
          pendingAction?.kind === 'activate'
            ? t('Active cinemas appear in the public catalog and can schedule screenings.')
            : pendingAction?.kind === 'deactivate'
              ? t(
                  'Deactivating hides the cinema from the public catalog. Cinemas with running or upcoming screenings cannot be deactivated.',
                )
              : pendingAction?.kind === 'close'
                ? t(
                    'This action is permanent and makes the cinema read-only. Reassign employees and finish or cancel screenings before closing.',
                  )
                : t(
                    'This cannot be undone. Draft cinemas with rooms, assigned employees or screenings cannot be deleted.',
                  )
        }
        confirmLabel={
          pendingAction?.kind === 'activate'
            ? t('Activate')
            : pendingAction?.kind === 'deactivate'
              ? t('Deactivate')
              : pendingAction?.kind === 'close'
                ? t('Close permanently')
                : t('Delete draft')
        }
        onConfirm={handleConfirmAction}
      />
    </div>
  );
}
