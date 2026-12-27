import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type OnChangeFn,
  type PaginationState,
  type SortingState,
} from '@tanstack/react-table';
import { ChevronLeftIcon, ChevronRightIcon, RotateCwIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getErrorMessage } from '@/api/errors';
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
import { cn } from '@/lib/cn';

const SKELETON_ROWS = 5;

type DataTableProps<TData, TValue> = {
  columns: ColumnDef<TData, TValue>[];
  data: TData[] | undefined;
  /** Accessible name of the table, for example "Movies". */
  label: string;
  /** First load: shows skeleton rows instead of data. */
  isLoading?: boolean;
  /** Any truthy value shows the error state; the message comes from `getErrorMessage`. */
  error?: unknown;
  /** Shows a "Try again" button in the error state. */
  onRetry?: () => void;
  emptyMessage?: string;
  /** Rows per page. Defaults to 10. */
  pageSize?: number;
  /** Controlled sorting. Leave out to let the table keep its own state. */
  sorting?: SortingState;
  /** Called with the new sorting after a header click, for example to refetch from the API. */
  onSortingChange?: (sorting: SortingState) => void;
  /** Controlled pagination (`pageIndex` starts at 0). */
  pagination?: PaginationState;
  onPaginationChange?: (pagination: PaginationState) => void;
  /**
   * Total rows on the server. Setting it switches to server mode: `data` is the current page,
   * already sorted, and the table only reports sorting and page changes.
   */
  rowCount?: number;
  getRowId?: (row: TData, index: number) => string;
  className?: string;
};

/** Resolves a TanStack updater, keeps local state when uncontrolled and reports the result. */
function useTableState<T>(
  initial: T,
  controlled: T | undefined,
  onChange: ((value: T) => void) | undefined,
): [T, OnChangeFn<T>] {
  const [local, setLocal] = useState(initial);
  const value = controlled ?? local;
  const setValue: OnChangeFn<T> = (updater) => {
    const next = typeof updater === 'function' ? (updater as (old: T) => T)(value) : updater;
    if (controlled === undefined) setLocal(next);
    onChange?.(next);
  };
  return [value, setValue];
}

export function DataTable<TData, TValue>({
  columns,
  data,
  label,
  isLoading = false,
  error,
  onRetry,
  emptyMessage,
  pageSize = 10,
  sorting: sortingProp,
  onSortingChange,
  pagination: paginationProp,
  onPaginationChange,
  rowCount,
  getRowId,
  className,
}: DataTableProps<TData, TValue>) {
  const { t } = useTranslation();
  const resolvedEmptyMessage = emptyMessage ?? t('No data');
  const [sorting, setSorting] = useTableState<SortingState>([], sortingProp, onSortingChange);
  const [pagination, setPagination] = useTableState<PaginationState>(
    { pageIndex: 0, pageSize },
    paginationProp,
    onPaginationChange,
  );
  const serverMode = rowCount !== undefined;

  const handleSortingChange: OnChangeFn<SortingState> = (updater) => {
    setSorting(updater);
    // TanStack resets the page by itself only while the table owns it.
    if ((serverMode || paginationProp) && pagination.pageIndex !== 0) {
      setPagination({ ...pagination, pageIndex: 0 });
    }
  };

  // TanStack Table returns new functions on every render, which the React Compiler lint
  // cannot memoize safely; the table instance is local to this component.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: data ?? [],
    columns,
    state: { sorting, pagination },
    onSortingChange: handleSortingChange,
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    manualSorting: serverMode,
    manualPagination: serverMode,
    // Loading rows counts as a data change: it would send a page from the URL back to the first one.
    autoResetPageIndex: !serverMode && !paginationProp,
    sortDescFirst: false,
    rowCount,
    getRowId,
  });

  const columnCount = table.getVisibleLeafColumns().length;
  const rows = table.getRowModel().rows;
  const pageCount = table.getPageCount();

  let body: React.ReactNode;
  if (isLoading) {
    body = Array.from({ length: Math.min(SKELETON_ROWS, pageSize) }, (_, rowIndex) => (
      <TableRow key={rowIndex} className="hover:bg-transparent">
        {Array.from({ length: columnCount }, (_, cellIndex) => (
          <TableCell key={cellIndex}>
            <Skeleton className="h-4 w-full min-w-16" />
          </TableCell>
        ))}
      </TableRow>
    ));
  } else if (error) {
    body = (
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={columnCount} className="h-32 text-center whitespace-normal">
          <div role="alert" className="flex flex-col items-center gap-3">
            <p className="text-error">{getErrorMessage(error)}</p>
            {onRetry && (
              <Button size="sm" variant="outline" onClick={onRetry}>
                <RotateCwIcon className="size-4" aria-hidden="true" />
                {t('Try again')}
              </Button>
            )}
          </div>
        </TableCell>
      </TableRow>
    );
  } else if (rows.length === 0) {
    body = (
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={columnCount} className="h-32 text-center text-muted-foreground">
          {resolvedEmptyMessage}
        </TableCell>
      </TableRow>
    );
  } else {
    body = rows.map((row) => (
      <TableRow key={row.id} data-state={row.getIsSelected() ? 'selected' : undefined}>
        {row.getVisibleCells().map((cell) => (
          <TableCell key={cell.id}>
            {flexRender(cell.column.columnDef.cell, cell.getContext())}
          </TableCell>
        ))}
      </TableRow>
    ));
  }

  return (
    <div
      className={cn(
        'min-w-0 w-full overflow-hidden rounded-xl border border-border bg-panel',
        className,
      )}
    >
      <Table aria-label={label} aria-busy={isLoading || undefined}>
        <TableHeader>
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow key={headerGroup.id} className="hover:bg-transparent">
              {headerGroup.headers.map((header) => {
                const sorted = header.column.getIsSorted();
                return (
                  <TableHead
                    key={header.id}
                    colSpan={header.colSpan}
                    aria-sort={
                      header.column.getCanSort()
                        ? sorted === 'asc'
                          ? 'ascending'
                          : sorted === 'desc'
                            ? 'descending'
                            : 'none'
                        : undefined
                    }
                  >
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </TableHead>
                );
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>{body}</TableBody>
      </Table>

      {!isLoading && !error && pageCount > 1 && (
        <nav
          aria-label={t('{{label}} pages', { label })}
          className="flex items-center justify-between gap-3 border-t border-border px-3 py-2"
        >
          <p className="text-xs text-muted-foreground">
            {t('Page {{page}} of {{totalPages}}', {
              page: pagination.pageIndex + 1,
              totalPages: pageCount,
            })}
          </p>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className="px-3"
              aria-label={t('Previous page')}
              disabled={!table.getCanPreviousPage()}
              onClick={() => table.previousPage()}
            >
              <ChevronLeftIcon className="size-4" aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="px-3"
              aria-label={t('Next page')}
              disabled={!table.getCanNextPage()}
              onClick={() => table.nextPage()}
            >
              <ChevronRightIcon className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </nav>
      )}
    </div>
  );
}
