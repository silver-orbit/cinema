import { can } from '@repo/contracts';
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
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import {
  getGetComboQueryKey,
  getListCombosQueryKey,
  useDeleteCombo,
  useListCombos,
  useUpdateCombo,
} from '@/api/generated/endpoints/combos/combos';
import { ComboStatus, ErrorCode, ListCombosStatus, type Combo } from '@/api/generated/model';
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
import { ComboFormDialog } from '@/features/combos/combo-form-dialog';
import { ComboThumbnail } from '@/features/combos/combo-thumbnail';
import {
  DEFAULT_COMBO_SORT,
  PAGE_SIZE,
  parseCombosParams,
  serializeCombosParams,
  toListCombosParams,
  type ComboSortField,
} from '@/features/combos/combos.search';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate } from '@/lib/format';

const ALL = '__all__';

type PendingAction =
  | { kind: 'deactivate'; combo: Combo }
  | { kind: 'activate'; combo: Combo }
  | { kind: 'delete'; combo: Combo };

export function CombosPage() {
  const { user } = useSession();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = useMemo(() => parseCombosParams(searchParams), [searchParams]);
  const apiParams = useMemo(() => toListCombosParams(query), [query]);
  const canManage = !!user && can(user.role, 'combos:manage');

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
    setSearchParams(serializeCombosParams(merged), { replace });
  };

  // Always keep a ref to the latest URL params so debounced typing merges safely.
  const searchParamsRef = useRef(searchParams);
  useEffect(() => {
    searchParamsRef.current = searchParams;
  }, [searchParams]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = searchInput.trim();
      const latest = parseCombosParams(searchParamsRef.current);
      if (trimmed === (latest.q ?? '')) return;
      setSearchParams(serializeCombosParams({ ...latest, q: trimmed || undefined, page: 1 }), {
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

  const listQuery = useListCombos(apiParams, {
    query: { placeholderData: keepPreviousData },
  });
  const page = listQuery.data;

  const invalidateList = () =>
    void queryClient.invalidateQueries({ queryKey: getListCombosQueryKey() });

  const updateMutation = useUpdateCombo({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(getGetComboQueryKey(response.data.id), response);
        invalidateList();
        setActionError(null);
      },
    },
  });

  const deleteMutation = useDeleteCombo({
    mutation: {
      onSuccess: (_data, variables) => {
        queryClient.removeQueries({ queryKey: getGetComboQueryKey(variables.id) });
        invalidateList();
        setActionError(null);
        toast.success('Combo deleted');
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

  const hasFilters = !!query.q || query.status !== undefined;

  const handleConfirmAction = async () => {
    if (!pendingAction) return;
    const { kind, combo } = pendingAction;
    try {
      if (kind === 'delete') {
        await deleteMutation.mutateAsync({ id: combo.id });
        return;
      }
      const nextStatus = kind === 'deactivate' ? ComboStatus.inactive : ComboStatus.active;
      await updateMutation.mutateAsync({ id: combo.id, data: { status: nextStatus } });
      toast.success(
        kind === 'deactivate' ? `Stopped selling "${combo.name}"` : `"${combo.name}" is now active`,
      );
    } catch (error) {
      const message = getErrorMessage(error);
      setActionError(message);
      toast.error(message);
      if (error instanceof ApiError && error.code === ErrorCode.COMBONOT_FOUND) {
        invalidateList();
      }
    }
  };

  const columns = useMemo<ColumnDef<Combo>[]>(() => {
    return [
      {
        accessorKey: 'code',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Code" />,
        cell: ({ row }) => (
          <span className="font-mono text-xs whitespace-nowrap">{row.original.code}</span>
        ),
      },
      {
        accessorKey: 'name',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Combo" />,
        cell: ({ row }) => {
          const combo = row.original;
          return (
            <div className="flex max-w-64 min-w-44 items-center gap-3">
              <ComboThumbnail src={combo.imageUrl} alt={combo.name} size="table" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-foreground">{combo.name}</p>
                {combo.description ? (
                  <p className="truncate text-xs text-muted-foreground">{combo.description}</p>
                ) : null}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'price',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Default price" />,
        cell: ({ row }) => (
          <span className="font-semibold whitespace-nowrap tabular-nums">
            {formatCurrency(row.original.price)}
          </span>
        ),
      },
      {
        accessorKey: 'status',
        enableSorting: false,
        header: 'Status',
        cell: ({ row }) => {
          const active = row.original.status === ComboStatus.active;
          return (
            <span
              className={cn(
                'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
                active
                  ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                  : 'border-border bg-white/5 text-muted-foreground',
              )}
            >
              {active ? 'Active' : 'Inactive'}
            </span>
          );
        },
      },
      {
        accessorKey: 'createdAt',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Created" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap">{formatDate(row.original.createdAt)}</span>
        ),
      },
      {
        id: 'actions',
        enableSorting: false,
        cell: ({ row }) => {
          const combo = row.original;
          const isActive = combo.status === ComboStatus.active;
          return (
            <div className="flex items-center justify-end gap-1">
              <Button
                variant="ghost"
                size="icon"
                aria-label={`${canManage ? 'Edit' : 'View'} ${combo.name}`}
                onClick={() => {
                  setSelectedId(combo.id);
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
                    aria-label={isActive ? `Stop selling ${combo.name}` : `Activate ${combo.name}`}
                    onClick={() =>
                      setPendingAction({
                        kind: isActive ? 'deactivate' : 'activate',
                        combo,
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
                    aria-label={`Delete ${combo.name}`}
                    onClick={() => setPendingAction({ kind: 'delete', combo })}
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
  }, [canManage]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Combos</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage chain-wide food and beverage combo catalog items and default VND pricing.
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
            New combo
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
          <Label htmlFor="combos-search" className="text-xs">
            Search
          </Label>
          <Input
            id="combos-search"
            placeholder="Code or name…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="w-60"
          />
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="combos-status" className="text-xs">
            Status
          </Label>
          <Select
            value={query.status ?? ALL}
            onValueChange={(v) =>
              update({ status: v === ALL ? undefined : (v as ListCombosStatus), page: 1 }, true)
            }
          >
            <SelectTrigger id="combos-status" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All statuses</SelectItem>
              <SelectItem value={ListCombosStatus.active}>Active</SelectItem>
              <SelectItem value={ListCombosStatus.inactive}>Inactive</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {hasFilters ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearchInput('');
              update({ q: undefined, status: undefined, page: 1 }, true);
            }}
          >
            Clear filters
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={page?.data}
        label="Combos"
        isLoading={listQuery.isLoading}
        error={listQuery.error}
        onRetry={() => void listQuery.refetch()}
        emptyMessage={hasFilters ? 'No combos match your filters.' : 'No combos yet.'}
        sorting={[{ id: query.sort.id, desc: query.sort.desc }]}
        onSortingChange={(sorting: SortingState) => {
          const next = sorting[0]
            ? { id: sorting[0].id as ComboSortField, desc: sorting[0].desc }
            : DEFAULT_COMBO_SORT;
          update({ sort: next, page: 1 });
        }}
        pagination={{ pageIndex: query.page - 1, pageSize: PAGE_SIZE }}
        onPaginationChange={(p) => update({ page: p.pageIndex + 1 })}
        rowCount={page?.meta.total ?? 0}
        getRowId={(row) => row.id}
      />

      <ComboFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        comboId={selectedId}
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
            ? `Stop selling "${pendingAction.combo.name}"?`
            : pendingAction?.kind === 'activate'
              ? `Activate "${pendingAction.combo.name}"?`
              : pendingAction
                ? `Delete combo "${pendingAction.combo.code}"?`
                : ''
        }
        description={
          pendingAction?.kind === 'deactivate'
            ? 'Stopping sales marks this combo inactive across the catalog without removing existing cinema offerings.'
            : pendingAction?.kind === 'activate'
              ? 'This combo will become available for sale again.'
              : 'This cannot be undone. Combos referenced by cinema offerings or historical records cannot be deleted.'
        }
        confirmLabel={
          pendingAction?.kind === 'deactivate'
            ? 'Stop selling'
            : pendingAction?.kind === 'activate'
              ? 'Activate'
              : 'Delete combo'
        }
        onConfirm={handleConfirmAction}
      />
    </div>
  );
}
