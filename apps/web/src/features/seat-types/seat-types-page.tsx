import { can } from '@repo/contracts';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import { PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import {
  getListSeatTypesQueryKey,
  useDeleteSeatType,
  useListSeatTypes,
} from '@/api/generated/endpoints/seat-types/seat-types';
import { ErrorCode, type SeatType } from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableColumnHeader } from '@/components/data-table/data-table-column-header';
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
import { SeatTypeFormDialog } from '@/features/seat-types/seat-type-form-dialog';
import {
  PAGE_SIZE,
  parseSeatTypesParams,
  serializeSeatTypesParams,
  toListSeatTypesParams,
} from '@/features/seat-types/seat-types.search';
import { formatDate } from '@/lib/format';

const DIMENSION_OPTIONS = [1, 2, 3, 4];
const ALL = '__all__';

export function SeatTypesPage() {
  const { t } = useTranslation('admin');
  const { user } = useSession();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = useMemo(() => parseSeatTypesParams(searchParams), [searchParams]);
  const apiParams = useMemo(() => toListSeatTypesParams(query), [query]);
  const canManage = !!user && can(user.role, 'seat-types:manage');

  const [searchInput, setSearchInput] = useState(query.q ?? '');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<SeatType | undefined>(undefined);
  const [deleting, setDeleting] = useState<SeatType | undefined>(undefined);

  const update = (patch: Partial<typeof query>, replace = false) => {
    const next = serializeSeatTypesParams({ ...query, ...patch });
    setSearchParams(next, { replace });
  };

  // setSearchParams' function form still closes over the render-time params, so the
  // debounced write merges into this ref instead, which always holds the latest URL.
  const searchParamsRef = useRef(searchParams);
  useEffect(() => {
    searchParamsRef.current = searchParams;
  }, [searchParams]);

  // Debounce the search box into the URL; typing resets to page 1.
  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = searchInput.trim();
      const latest = parseSeatTypesParams(searchParamsRef.current);
      if (trimmed === (latest.q ?? '')) return;
      setSearchParams(serializeSeatTypesParams({ ...latest, q: trimmed || undefined, page: 1 }), {
        replace: true,
      });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  // External q changes (Back/Forward, Clear filters) update the box; skipped while
  // it only differs from the typed text so typing isn't clobbered mid-debounce.
  const [lastQ, setLastQ] = useState(query.q ?? '');
  if ((query.q ?? '') !== lastQ) {
    setLastQ(query.q ?? '');
    if (searchInput.trim() !== (query.q ?? '')) setSearchInput(query.q ?? '');
  }

  const listQuery = useListSeatTypes(apiParams, {
    query: { placeholderData: keepPreviousData },
  });
  const page = listQuery.data;
  // Hook-level onSuccess survives the confirm dialog unmounting mid-request.
  const deleteMutation = useDeleteSeatType({
    mutation: {
      onSuccess: (_data, variables) => {
        toast.success(t('Seat type {{code}} deleted', { code: variables.code }));
        void queryClient.invalidateQueries({ queryKey: getListSeatTypesQueryKey() });
      },
    },
  });

  // An out-of-range page (e.g. deleting the last row) is replaced with the last valid one.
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

  const hasFilters = !!query.q || query.width !== undefined || query.maxOccupancy !== undefined;

  const columns = useMemo<ColumnDef<SeatType>[]>(() => {
    const cols: ColumnDef<SeatType>[] = [
      {
        accessorKey: 'code',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Code')} />,
        cell: ({ row }) => <span className="font-mono text-xs">{row.original.code}</span>,
      },
      {
        accessorKey: 'name',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Name')} />,
      },
      {
        accessorKey: 'width',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Width')} />,
        cell: ({ row }) => t('{{count}} cell', { count: row.original.width }),
      },
      {
        accessorKey: 'maxOccupancy',
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t('Max occupancy')} />
        ),
        cell: ({ row }) => t('{{count}} guest', { count: row.original.maxOccupancy }),
      },
      {
        accessorKey: 'createdAt',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Created')} />,
        cell: ({ row }) => formatDate(row.original.createdAt),
      },
    ];
    if (canManage) {
      cols.push({
        id: 'actions',
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('Edit {{name}}', { name: row.original.name })}
              onClick={() => {
                setEditing(row.original);
                setDialogOpen(true);
              }}
            >
              <PencilIcon className="size-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('Delete {{name}}', { name: row.original.name })}
              onClick={() => setDeleting(row.original)}
            >
              <Trash2Icon className="size-4" />
            </Button>
          </div>
        ),
      });
    }
    return cols;
  }, [canManage, t]);

  const handleDelete = async () => {
    if (!deleting) return;
    try {
      await deleteMutation.mutateAsync({ code: deleting.code });
    } catch (error) {
      if (error instanceof ApiError && error.code === ErrorCode.SEAT_TYPENOT_FOUND) {
        toast.error(getErrorMessage(error));
        void queryClient.invalidateQueries({ queryKey: getListSeatTypesQueryKey() });
      } else {
        toast.error(getErrorMessage(error));
      }
    }
    // Resolve in all cases so the dialog closes; handled errors were already toasted.
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">{t('Seat types')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('Seat type codes, grid width and maximum occupancy used by room layouts.')}
          </p>
        </div>
        {canManage && (
          <Button
            onClick={() => {
              setEditing(undefined);
              setDialogOpen(true);
            }}
          >
            <PlusIcon className="size-4" aria-hidden="true" />
            {t('New seat type')}
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="seat-type-search" className="text-xs">
            {t('Search')}
          </Label>
          <Input
            id="seat-type-search"
            placeholder={t('Code or name…')}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="w-56"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="seat-type-width" className="text-xs">
            {t('Width')}
          </Label>
          <Select
            value={query.width === undefined ? ALL : String(query.width)}
            onValueChange={(v) =>
              update({ width: v === ALL ? undefined : Number(v), page: 1 }, true)
            }
          >
            <SelectTrigger id="seat-type-width" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('All')}</SelectItem>
              {DIMENSION_OPTIONS.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="seat-type-max-occupancy" className="text-xs">
            {t('Max occupancy')}
          </Label>
          <Select
            value={query.maxOccupancy === undefined ? ALL : String(query.maxOccupancy)}
            onValueChange={(v) =>
              update({ maxOccupancy: v === ALL ? undefined : Number(v), page: 1 }, true)
            }
          >
            <SelectTrigger id="seat-type-max-occupancy" className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('All')}</SelectItem>
              {DIMENSION_OPTIONS.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {hasFilters && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearchInput('');
              update({ q: undefined, width: undefined, maxOccupancy: undefined, page: 1 }, true);
            }}
          >
            {t('Clear filters')}
          </Button>
        )}
      </div>

      <DataTable
        columns={columns}
        data={page?.data}
        label={t('Seat types')}
        isLoading={listQuery.isLoading}
        error={listQuery.error}
        onRetry={() => void listQuery.refetch()}
        emptyMessage={hasFilters ? t('No seat types match your filters.') : t('No seat types yet.')}
        sorting={[{ id: query.sort.id, desc: query.sort.desc }]}
        onSortingChange={(sorting: SortingState) => {
          const next = sorting[0] ?? { id: 'code', desc: false };
          update({ sort: next as typeof query.sort, page: 1 });
        }}
        pagination={{ pageIndex: query.page - 1, pageSize: PAGE_SIZE }}
        onPaginationChange={(p) => update({ page: p.pageIndex + 1 })}
        rowCount={page?.meta.total ?? 0}
        getRowId={(row) => row.code}
      />

      <SeatTypeFormDialog open={dialogOpen} onOpenChange={setDialogOpen} seatType={editing} />

      <ConfirmDialog
        open={deleting !== undefined}
        onOpenChange={(open) => {
          if (!open) setDeleting(undefined);
        }}
        variant="destructive"
        title={t('Delete seat type {{code}}?', { code: deleting?.code ?? '' })}
        description={t(
          'This cannot be undone. Seat types used by a room layout or price list cannot be deleted.',
        )}
        confirmLabel={t('Delete')}
        onConfirm={handleDelete}
      />
    </div>
  );
}
