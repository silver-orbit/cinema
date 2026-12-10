import type { ColumnDef } from '@tanstack/react-table';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/client';
import { DataTable, DataTableColumnHeader } from '@/components/data-table';

type MovieRow = {
  id: string;
  title: string;
  year: number;
};

const columns: ColumnDef<MovieRow>[] = [
  {
    accessorKey: 'title',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Title" />,
  },
  {
    accessorKey: 'year',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Year" />,
  },
];

const movies: MovieRow[] = [
  { id: '1', title: 'Spider-Man', year: 2026 },
  { id: '2', title: 'Dune', year: 2024 },
  { id: '3', title: 'Exhuma', year: 2025 },
];

describe('DataTable', () => {
  it('renders rows from data', () => {
    render(<DataTable label="Movies" columns={columns} data={movies} />);

    const table = screen.getByRole('table', { name: 'Movies' });
    expect(within(table).getByText('Spider-Man')).toBeInTheDocument();
    expect(within(table).getByText('Dune')).toBeInTheDocument();
    expect(within(table).getByText('Exhuma')).toBeInTheDocument();
  });

  it('shows the empty message when data is empty', () => {
    render(<DataTable label="Movies" columns={columns} data={[]} />);

    expect(screen.getByText('No data')).toBeInTheDocument();
  });

  it('shows skeleton rows while loading', () => {
    const { container } = render(
      <DataTable label="Movies" columns={columns} data={undefined} isLoading />,
    );

    expect(screen.getByRole('table', { name: 'Movies' })).toHaveAttribute('aria-busy', 'true');
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
  });

  it('shows a mapped error message and calls onRetry', () => {
    const onRetry = vi.fn();
    const error = new ApiError(0, 'NETWORK_ERROR', 'Raw error');

    render(
      <DataTable label="Movies" columns={columns} data={[]} error={error} onRetry={onRetry} />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Cannot reach the server. Check your connection and try again.',
    );
    expect(screen.queryByText('Raw error')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('calls onSortingChange with ascending, descending, then unsorted on header clicks', () => {
    const onSortingChange = vi.fn();
    render(
      <DataTable
        label="Movies"
        columns={columns}
        data={movies}
        onSortingChange={onSortingChange}
      />,
    );

    const titleHeader = screen.getByRole('button', { name: 'Title' });

    fireEvent.click(titleHeader);
    expect(onSortingChange).toHaveBeenNthCalledWith(1, [{ id: 'title', desc: false }]);
    expect(titleHeader.closest('th')).toHaveAttribute('aria-sort', 'ascending');

    fireEvent.click(titleHeader);
    expect(onSortingChange).toHaveBeenNthCalledWith(2, [{ id: 'title', desc: true }]);
    expect(titleHeader.closest('th')).toHaveAttribute('aria-sort', 'descending');

    fireEvent.click(titleHeader);
    expect(onSortingChange).toHaveBeenNthCalledWith(3, []);
    expect(titleHeader.closest('th')).toHaveAttribute('aria-sort', 'none');
  });

  it('paginates rows when data exceeds pageSize', () => {
    render(<DataTable label="Movies" columns={columns} data={movies} pageSize={2} />);

    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
    expect(screen.getByText('Spider-Man')).toBeInTheDocument();
    expect(screen.queryByText('Exhuma')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));

    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument();
    expect(screen.getByText('Exhuma')).toBeInTheDocument();
    expect(screen.queryByText('Spider-Man')).not.toBeInTheDocument();
  });

  it('resets pageIndex to 0 when sorting changes in server mode', () => {
    const onPaginationChange = vi.fn();
    render(
      <DataTable
        label="Movies"
        columns={columns}
        data={movies}
        pageSize={2}
        rowCount={6}
        onPaginationChange={onPaginationChange}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Title' }));

    expect(onPaginationChange).toHaveBeenLastCalledWith({ pageIndex: 0, pageSize: 2 });
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
  });
});
