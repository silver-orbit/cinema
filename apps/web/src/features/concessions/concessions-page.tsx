import { can, CONCESSION_TYPES, type ConcessionType } from '@repo/contracts';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import {
  EyeIcon,
  OctagonXIcon,
  PauseCircleIcon,
  PencilIcon,
  PlayCircleIcon,
  PlusIcon,
  Trash2Icon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import {
  getGetConcessionQueryKey,
  getListConcessionsQueryKey,
  useDeleteConcession,
  useListConcessions,
  useUpdateConcession,
} from '@/api/generated/endpoints/concessions/concessions';
import {
  ConcessionStatus,
  ErrorCode,
  ListConcessionsStatus,
  type Concession,
  type ListConcessionsType,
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
import { ConcessionFormDialog } from '@/features/concessions/concession-form-dialog';
import { ConcessionThumbnail } from '@/features/concessions/concession-thumbnail';
import {
  CONCESSION_TYPE_LABELS,
  DEFAULT_CONCESSION_SORT,
  PAGE_SIZE,
  parseConcessionsParams,
  serializeConcessionsParams,
  toListConcessionsParams,
  type ConcessionSortField,
} from '@/features/concessions/concessions.search';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate } from '@/lib/format';

const ALL = '__all__';

const TYPE_BADGE_STYLES: Record<ConcessionType, string> = {
  food: 'border-amber-500/30 bg-amber-500/15 text-amber-200',
  drink: 'border-sky-500/30 bg-sky-500/15 text-sky-200',
  combo: 'border-primary/30 bg-primary/15 text-primary',
};

type PendingAction =
  | { kind: 'deactivate'; concession: Concession }
  | { kind: 'activate'; concession: Concession }
  | { kind: 'delete'; concession: Concession };

export function ConcessionsPage() {
  const { t } = useTranslation('admin');
  const { user } = useSession();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = useMemo(() => parseConcessionsParams(searchParams), [searchParams]);
  const apiParams = useMemo(() => toListConcessionsParams(query), [query]);
  const canManage = !!user && can(user.role, 'concessions:manage');

  const [searchInput, setSearchInput] = useState(query.q ?? '');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const update = (patch: Partial<typeof query>, replace = false) => {
    const draftQ = searchInput.trim() || undefined;
    const merged = {
      ...query,
      q: 'q' in patch ? patch.q : draftQ,
      ...patch,
    };
    setSearchParams(serializeConcessionsParams(merged), { replace });
  };

  // Always keep a ref to the latest URL params so debounced typing merges safely.
  const searchParamsRef = useRef(searchParams);
  useEffect(() => {
    searchParamsRef.current = searchParams;
  }, [searchParams]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = searchInput.trim();
      const latest = parseConcessionsParams(searchParamsRef.current);
      if (trimmed === (latest.q ?? '')) return;
      setSearchParams(serializeConcessionsParams({ ...latest, q: trimmed || undefined, page: 1 }), {
        replace: true,
      });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  // Sync external URL changes (Back/Forward, Clear filters) back into the search box.
  const [lastQ, setLastQ] = useState(query.q ?? '');
  if ((query.q ?? '') !== lastQ) {
    setLastQ(query.q ?? '');
    if (searchInput.trim() !== (query.q ?? '')) setSearchInput(query.q ?? '');
  }

  const listQuery = useListConcessions(apiParams, {
    query: { placeholderData: keepPreviousData },
  });
  const page = listQuery.data;

  const invalidateList = () =>
    void queryClient.invalidateQueries({ queryKey: getListConcessionsQueryKey() });

  const updateMutation = useUpdateConcession({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(getGetConcessionQueryKey(response.data.id), response);
        invalidateList();
        setActionError(null);
      },
    },
  });

  const deleteMutation = useDeleteConcession({
    mutation: {
      onSuccess: (_data, variables) => {
        queryClient.removeQueries({ queryKey: getGetConcessionQueryKey(variables.id) });
        invalidateList();
        setActionError(null);
        toast.success(t('Concession deleted'));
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

  const hasFilters = !!query.q || query.type !== undefined || query.status !== undefined;

  const handleConfirmAction = async () => {
    if (!pendingAction) return;
    const { kind, concession } = pendingAction;
    try {
      if (kind === 'delete') {
        await deleteMutation.mutateAsync({ id: concession.id });
        return;
      }
      const nextStatus =
        kind === 'deactivate' ? ConcessionStatus.inactive : ConcessionStatus.active;
      await updateMutation.mutateAsync({ id: concession.id, data: { status: nextStatus } });
      toast.success(
        kind === 'deactivate'
          ? t('Stopped selling "{{name}}"', { name: concession.name })
          : t('"{{name}}" is now active', { name: concession.name }),
      );
    } catch (error) {
      const message = getErrorMessage(error);
      setActionError(message);
      toast.error(message);
      if (error instanceof ApiError && error.code === ErrorCode.CONCESSIONNOT_FOUND) {
        invalidateList();
      }
    }
  };

  const columns = useMemo<ColumnDef<Concession>[]>(() => {
    return [
      {
        accessorKey: 'code',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Code')} />,
        cell: ({ row }) => (
          <span className="font-mono text-xs whitespace-nowrap">{row.original.code}</span>
        ),
      },
      {
        accessorKey: 'name',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Concession')} />,
        cell: ({ row }) => {
          const concession = row.original;
          return (
            <div className="flex max-w-64 min-w-44 items-center gap-3">
              <ConcessionThumbnail src={concession.imageUrl} alt={concession.name} size="table" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-foreground">{concession.name}</p>
                {concession.description ? (
                  <p className="truncate text-xs text-muted-foreground">{concession.description}</p>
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
                TYPE_BADGE_STYLES[type],
              )}
            >
              {/* i18n-dynamic */ t(CONCESSION_TYPE_LABELS[type])}
            </span>
          );
        },
      },
      {
        accessorKey: 'price',
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t('Default price')} />
        ),
        cell: ({ row }) => (
          <span className="font-semibold whitespace-nowrap tabular-nums">
            {formatCurrency(row.original.price)}
          </span>
        ),
      },
      {
        accessorKey: 'status',
        enableSorting: false,
        header: t('Status'),
        cell: ({ row }) => {
          const active = row.original.status === ConcessionStatus.active;
          return (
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
          );
        },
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
          const concession = row.original;
          const isActive = concession.status === ConcessionStatus.active;
          return (
            <div className="flex items-center justify-end gap-1">
              <Button
                variant="ghost"
                size="icon"
                aria-label={
                  canManage
                    ? t('Edit {{name}}', { name: concession.name })
                    : t('View {{name}}', { name: concession.name })
                }
                onClick={() => {
                  setSelectedId(concession.id);
                  setDialogOpen(true);
                }}
              >
                {canManage ? <PencilIcon className="size-4" /> : <EyeIcon className="size-4" />}
              </Button>
              {canManage ? (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={
                      isActive
                        ? t('Stop selling {{name}}', { name: concession.name })
                        : t('Activate {{name}}', { name: concession.name })
                    }
                    onClick={() =>
                      setPendingAction({
                        kind: isActive ? 'deactivate' : 'activate',
                        concession,
                      })
                    }
                  >
                    {isActive ? (
                      <PauseCircleIcon className="size-4" />
                    ) : (
                      <PlayCircleIcon className="size-4" />
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t('Delete {{name}}', { name: concession.name })}
                    onClick={() => setPendingAction({ kind: 'delete', concession })}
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
  }, [canManage, t]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">{t('Concessions')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('Manage chain-wide food, drink and combo concession items and default VND pricing.')}
          </p>
        </div>
        {canManage ? (
          <Button
            onClick={() => {
              setSelectedId(undefined);
              setDialogOpen(true);
            }}
          >
            <PlusIcon className="size-4" aria-hidden="true" />
            {t('New concession')}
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
          <Label htmlFor="concessions-search" className="text-xs">
            {t('Search')}
          </Label>
          <Input
            id="concessions-search"
            placeholder={t('Code or name…')}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="w-60"
          />
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="concessions-type" className="text-xs">
            {t('Type')}
          </Label>
          <Select
            value={query.type ?? ALL}
            onValueChange={(v) =>
              update({ type: v === ALL ? undefined : (v as ListConcessionsType), page: 1 }, true)
            }
          >
            <SelectTrigger id="concessions-type" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('All types')}</SelectItem>
              {CONCESSION_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {/* i18n-dynamic */ t(CONCESSION_TYPE_LABELS[type])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="concessions-status" className="text-xs">
            {t('Status')}
          </Label>
          <Select
            value={query.status ?? ALL}
            onValueChange={(v) =>
              update(
                { status: v === ALL ? undefined : (v as ListConcessionsStatus), page: 1 },
                true,
              )
            }
          >
            <SelectTrigger id="concessions-status" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('All statuses')}</SelectItem>
              <SelectItem value={ListConcessionsStatus.active}>{t('Active')}</SelectItem>
              <SelectItem value={ListConcessionsStatus.inactive}>{t('Inactive')}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {hasFilters ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearchInput('');
              update({ q: undefined, type: undefined, status: undefined, page: 1 }, true);
            }}
          >
            {t('Clear filters')}
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={page?.data}
        label={t('Concessions')}
        isLoading={listQuery.isLoading}
        error={listQuery.error}
        onRetry={() => void listQuery.refetch()}
        emptyMessage={
          hasFilters ? t('No concessions match your filters.') : t('No concessions yet.')
        }
        sorting={[{ id: query.sort.id, desc: query.sort.desc }]}
        onSortingChange={(sorting: SortingState) => {
          const next = sorting[0]
            ? { id: sorting[0].id as ConcessionSortField, desc: sorting[0].desc }
            : DEFAULT_CONCESSION_SORT;
          update({ sort: next, page: 1 });
        }}
        pagination={{ pageIndex: query.page - 1, pageSize: PAGE_SIZE }}
        onPaginationChange={(p) => update({ page: p.pageIndex + 1 })}
        rowCount={page?.meta.total ?? 0}
        getRowId={(row) => row.id}
      />

      <ConcessionFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        concessionId={selectedId}
        readOnly={!canManage}
      />

      <ConfirmDialog
        open={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open) setPendingAction(null);
        }}
        variant={pendingAction?.kind === 'delete' ? 'destructive' : 'default'}
        title={
          pendingAction?.kind === 'deactivate'
            ? t('Stop selling "{{name}}"?', { name: pendingAction.concession.name })
            : pendingAction?.kind === 'activate'
              ? t('Activate "{{name}}"?', { name: pendingAction.concession.name })
              : pendingAction
                ? t('Delete concession "{{code}}"?', { code: pendingAction.concession.code })
                : ''
        }
        description={
          pendingAction?.kind === 'deactivate'
            ? t(
                'Stopping sales marks this concession inactive across the catalog without removing existing cinema offerings.',
              )
            : pendingAction?.kind === 'activate'
              ? t('This concession will become available for sale again.')
              : t(
                  'This cannot be undone. Concessions referenced by cinema offerings or orders cannot be deleted.',
                )
        }
        confirmLabel={
          pendingAction?.kind === 'deactivate'
            ? t('Stop selling')
            : pendingAction?.kind === 'activate'
              ? t('Activate')
              : t('Delete concession')
        }
        onConfirm={handleConfirmAction}
      />
    </div>
  );
}
