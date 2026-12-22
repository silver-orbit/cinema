import type { ColumnDef } from '@tanstack/react-table';
import {
  ATTENDANCE_PAGE_SIZE,
  type AttendanceItem,
} from '@/features/staff/attendance/attendance.fixture';
import { DataTable } from '@/components/data-table/data-table';
import { cn } from '@/lib/cn';
import { formatTime } from '@/lib/format';

const STATUS_STYLES: Record<AttendanceItem['status'], { label: string; className: string }> = {
  checked_in: {
    label: 'Checked in',
    className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  not_checked_in: {
    label: 'Not checked in',
    className: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  },
  cancelled: {
    label: 'Cancelled',
    className: 'border-border bg-white/5 text-muted-foreground',
  },
};

const columns: ColumnDef<AttendanceItem>[] = [
  { accessorKey: 'seatLabel', header: 'Seat' },
  {
    accessorKey: 'seatType',
    header: 'Type',
    cell: ({ row }) => (
      <span>
        {row.original.seatType}
        {row.original.pairLabel && (
          <span className="ml-1 text-xs text-muted-foreground">({row.original.pairLabel})</span>
        )}
      </span>
    ),
  },
  { accessorKey: 'customerName', header: 'Guest' },
  {
    accessorKey: 'bookingCodeSuffix',
    header: 'Booking',
    cell: ({ row }) => `•••• ${row.original.bookingCodeSuffix}`,
  },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ row }) => {
      const cfg = STATUS_STYLES[row.original.status];
      return (
        <span
          className={cn(
            'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
            cfg.className,
          )}
        >
          {cfg.label}
        </span>
      );
    },
  },
  {
    accessorKey: 'checkedInAt',
    header: 'Checked in at',
    cell: ({ row }) =>
      row.original.checkedInAt ? (
        formatTime(row.original.checkedInAt)
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
  },
];

type AttendanceTableProps = {
  items: AttendanceItem[] | undefined;
  isLoading: boolean;
  error?: unknown;
  onRetry?: () => void;
  emptyMessage: string;
  pageIndex: number;
  total: number;
  onPageChange: (pageIndex: number) => void;
};

export function AttendanceTable({
  items,
  isLoading,
  error,
  onRetry,
  emptyMessage,
  pageIndex,
  total,
  onPageChange,
}: AttendanceTableProps) {
  return (
    <DataTable
      columns={columns}
      data={items}
      label="Attendance"
      isLoading={isLoading}
      error={error}
      onRetry={onRetry}
      emptyMessage={emptyMessage}
      pageSize={ATTENDANCE_PAGE_SIZE}
      rowCount={total}
      pagination={{ pageIndex, pageSize: ATTENDANCE_PAGE_SIZE }}
      onPaginationChange={(p) => onPageChange(p.pageIndex)}
    />
  );
}
