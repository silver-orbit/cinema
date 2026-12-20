import { keepPreviousData } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { EllipsisIcon, PlusIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useListCinemas } from '@/api/generated/endpoints/cinemas/cinemas';
import { useListPriceLists } from '@/api/generated/endpoints/pricing/pricing';
import type { PriceList } from '@/api/generated/model';
import { DataTable } from '@/components/data-table/data-table';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PriceListDeleteDialog } from '@/features/pricing/price-list-delete-dialog';
import {
  PAGE_SIZE,
  parsePricingParams,
  serializePricingParams,
  toListPriceListsParams,
} from '@/features/pricing/pricing.search';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';

const ALL = '__all__';

const validDateFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** '2026-12-01' → '1 Dec 2026' */
const formatValidDate = (d: string) => validDateFmt.format(new Date(`${d}T00:00:00Z`));

const formatRange = (list: PriceList) =>
  list.validTo
    ? `${formatValidDate(list.validFrom)} – ${formatValidDate(list.validTo)}`
    : `from ${formatValidDate(list.validFrom)} · no end date`;

function StatusBadge({ active }: { active: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold',
        active
          ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
          : 'border-border bg-white/5 text-muted-foreground',
      )}
    >
      {active ? 'Active' : 'Inactive'}
    </span>
  );
}

export function PricingPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = useMemo(() => parsePricingParams(searchParams), [searchParams]);
  const apiParams = useMemo(() => toListPriceListsParams(query), [query]);
  const [deleting, setDeleting] = useState<PriceList | null>(null);

  const update = (patch: Partial<typeof query>, replace = false) => {
    setSearchParams(serializePricingParams({ ...query, ...patch }), { replace });
  };

  const cinemasQuery = useListCinemas({ limit: 100 });
  const cinemas = cinemasQuery.data?.data ?? [];
  const cinemaName = (id: string) => cinemas.find((c) => c.id === id)?.name ?? `${id.slice(0, 8)}…`;

  const listQuery = useListPriceLists(apiParams, {
    query: { placeholderData: keepPreviousData },
  });
  const page = listQuery.data;

  // An out-of-range page (e.g. deleting the last row) is replaced with the last valid one.
  useEffect(() => {
    if (
      page !== undefined &&
      !listQuery.isPlaceholderData &&
      query.page > Math.max(1, page.meta.totalPages)
    ) {
      update({ page: Math.max(1, page.meta.totalPages) }, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.page, page]);

  const hasFilters =
    query.scope !== undefined ||
    query.cinemaId !== undefined ||
    query.active !== undefined ||
    query.date !== undefined;

  const columns = useMemo<ColumnDef<PriceList>[]>(
    () => [
      {
        id: 'name',
        accessorKey: 'name',
        header: 'Name',
        enableSorting: false,
        cell: ({ row }) => (
          <Link
            to={`/admin/pricing/${row.original.id}`}
            className="text-sm font-medium hover:underline"
          >
            {row.original.name}
          </Link>
        ),
      },
      {
        id: 'scope',
        header: 'Scope',
        enableSorting: false,
        cell: ({ row }) =>
          row.original.cinemaId ? cinemaName(row.original.cinemaId) : 'Whole chain',
      },
      {
        id: 'valid',
        header: 'Valid',
        enableSorting: false,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-sm">{formatRange(row.original)}</span>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        enableSorting: false,
        cell: ({ row }) => <StatusBadge active={row.original.active} />,
      },
      {
        id: 'updated',
        header: 'Updated',
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-sm text-muted-foreground">
            {formatDate(row.original.updatedAt)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={`Actions for ${row.original.name}`}>
                  <EllipsisIcon className="size-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild>
                  <Link to={`/admin/pricing/${row.original.id}`}>Open</Link>
                </DropdownMenuItem>
                <DropdownMenuItem className="text-error" onSelect={() => setDeleting(row.original)}>
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cinemas],
  );

  const filtersRow = (
    <div className="flex flex-wrap items-end gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor="pricing-scope" className="text-xs">
          Scope
        </Label>
        <Select
          value={query.scope ?? ALL}
          onValueChange={(v) =>
            update(
              {
                scope: v === ALL ? undefined : (v as 'chain' | 'cinema'),
                cinemaId: undefined,
                page: 1,
              },
              true,
            )
          }
        >
          <SelectTrigger id="pricing-scope" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All</SelectItem>
            <SelectItem value="chain">Whole chain</SelectItem>
            <SelectItem value="cinema">One cinema</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {query.scope === 'cinema' && (
        <div className="grid gap-1.5">
          <Label htmlFor="pricing-cinema" className="text-xs">
            Cinema
          </Label>
          <Select
            value={query.cinemaId ?? ALL}
            onValueChange={(v) => update({ cinemaId: v === ALL ? undefined : v, page: 1 }, true)}
          >
            <SelectTrigger id="pricing-cinema" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All cinemas</SelectItem>
              {cinemas.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="pricing-active" className="text-xs">
          Status
        </Label>
        <Select
          value={query.active === undefined ? ALL : String(query.active)}
          onValueChange={(v) =>
            update({ active: v === ALL ? undefined : v === 'true', page: 1 }, true)
          }
        >
          <SelectTrigger id="pricing-active" className="w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All</SelectItem>
            <SelectItem value="true">Active</SelectItem>
            <SelectItem value="false">Inactive</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="pricing-date" className="text-xs">
          In effect on
        </Label>
        <Input
          id="pricing-date"
          type="date"
          className="w-40"
          value={query.date ?? ''}
          onChange={(e) => update({ date: e.target.value || undefined, page: 1 }, true)}
        />
      </div>
      {hasFilters && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            update(
              {
                scope: undefined,
                cinemaId: undefined,
                active: undefined,
                date: undefined,
                page: 1,
              },
              true,
            )
          }
        >
          Clear filters
        </Button>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Pricing</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Price lists for the whole chain or one cinema, and the screenings they cover.
          </p>
        </div>
        <Button asChild>
          <Link to="/admin/pricing/new">
            <PlusIcon className="size-4" aria-hidden="true" />
            New price list
          </Link>
        </Button>
      </div>

      {filtersRow}

      <DataTable
        columns={columns}
        data={page?.data}
        label="Price lists"
        isLoading={listQuery.isLoading}
        error={listQuery.error}
        onRetry={() => void listQuery.refetch()}
        emptyMessage={hasFilters ? 'No price lists match your filters.' : 'No price lists yet.'}
        pagination={{ pageIndex: query.page - 1, pageSize: PAGE_SIZE }}
        onPaginationChange={(p) => update({ page: p.pageIndex + 1 })}
        rowCount={page?.meta.total ?? 0}
        getRowId={(row) => row.id}
      />

      {!listQuery.isLoading && !listQuery.isError && (page?.data.length ?? 0) === 0 && (
        <Button asChild variant="outline" size="sm" className="-mt-2">
          <Link to="/admin/pricing/new">
            <PlusIcon className="size-4" aria-hidden="true" />
            New price list
          </Link>
        </Button>
      )}

      {deleting && (
        <PriceListDeleteDialog
          open
          priceList={deleting}
          onOpenChange={(o) => {
            if (!o) setDeleting(null);
          }}
        />
      )}
    </div>
  );
}
