import { can } from '@repo/contracts';
import { keepPreviousData } from '@tanstack/react-query';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import { EyeIcon, RotateCcwIcon, UserPlusIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useSearchParams } from 'react-router';
import { useListUsers } from '@/api/generated/endpoints/users/users';
import type { ListUsersRole, ListUsersStatus, UserAdmin } from '@/api/generated/model';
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
import { UserRoleBadge, UserStatusBadge } from '@/features/users/user-badges';
import { userQueryKeys } from '@/features/users/users.queries';
import {
  DEFAULT_USER_SORT,
  PAGE_SIZE,
  parseUsersParams,
  serializeUsersParams,
  toListUsersParams,
  USER_ROLES,
  USER_STATUS_LABELS,
  USER_STATUSES,
  type UsersQuery,
} from '@/features/users/users.search';
import { getRoleLabel } from '@/layouts/role-label';
import { formatDate } from '@/lib/format';

const ALL = '__all__';

export function UsersPage() {
  const { t } = useTranslation('admin');
  const location = useLocation();
  const { user: currentUser } = useSession();
  const canCreate = currentUser !== null && can(currentUser.role, 'users:create');
  const [searchParams, setSearchParams] = useSearchParams();
  const query = useMemo(() => parseUsersParams(searchParams), [searchParams]);
  const apiParams = useMemo(() => toListUsersParams(query), [query]);

  const [searchInput, setSearchInput] = useState(query.q ?? '');

  const update = (patch: Partial<UsersQuery>, replace = false) => {
    const next = serializeUsersParams({ ...query, ...patch });
    setSearchParams(next, { replace });
  };

  // Keep a ref to the latest URL params so debounced typing merges with mid-debounce filter/sort clicks.
  const searchParamsRef = useRef(searchParams);
  useEffect(() => {
    searchParamsRef.current = searchParams;
  }, [searchParams]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = searchInput.trim();
      const latest = parseUsersParams(searchParamsRef.current);
      if (trimmed === (latest.q ?? '')) return;
      setSearchParams(serializeUsersParams({ ...latest, q: trimmed || undefined, page: 1 }), {
        replace: true,
      });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  // Sync external URL changes (Back/Forward, Clear filters) into the search input without useEffect.
  const [lastQ, setLastQ] = useState(query.q ?? '');
  if ((query.q ?? '') !== lastQ) {
    setLastQ(query.q ?? '');
    if (searchInput.trim() !== (query.q ?? '')) setSearchInput(query.q ?? '');
  }

  const listQuery = useListUsers(apiParams, {
    query: {
      queryKey: userQueryKeys.list(apiParams),
      placeholderData: keepPreviousData,
    },
  });
  const page = listQuery.data;

  // Replace an out-of-range page (e.g. direct URL ?page=99) with the last valid page.
  useEffect(() => {
    if (
      !listQuery.isPlaceholderData &&
      page !== undefined &&
      query.page > Math.max(1, page.meta.totalPages)
    ) {
      update({ page: Math.max(1, page.meta.totalPages) }, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.page, page, listQuery.isPlaceholderData]);

  const hasFilters = Boolean(query.q || query.role || query.status);
  const returnTo = `${location.pathname}${location.search}`;

  const columns = useMemo<ColumnDef<UserAdmin>[]>(
    () => [
      {
        accessorKey: 'fullName',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Name')} />,
        cell: ({ row }) => (
          <div className="min-w-0 max-w-36 lg:max-w-48">
            <p className="truncate font-medium text-foreground">{row.original.fullName}</p>
          </div>
        ),
      },
      {
        accessorKey: 'email',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Email')} />,
        cell: ({ row }) => (
          <div className="min-w-0 max-w-40 lg:max-w-56">
            <p className="truncate text-body-foreground">{row.original.email}</p>
          </div>
        ),
      },
      {
        accessorKey: 'role',
        header: t('Role'),
        enableSorting: false,
        cell: ({ row }) => <UserRoleBadge role={row.original.role} />,
      },
      {
        accessorKey: 'status',
        header: t('Status'),
        enableSorting: false,
        cell: ({ row }) => <UserStatusBadge status={row.original.status} />,
      },
      {
        accessorKey: 'createdAt',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Created')} />,
        cell: ({ row }) => (
          <span className="tabular-nums text-soft-foreground">
            {formatDate(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: 'details',
        header: () => <span className="sr-only">{t('Details')}</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end">
            <Button variant="ghost" size="sm" asChild className="px-2.5">
              <Link
                to={`/admin/users/${row.original.id}`}
                state={{ returnTo }}
                aria-label={t('View {{fullName}}', { fullName: row.original.fullName })}
              >
                <EyeIcon className="size-4" aria-hidden="true" />
                <span className="hidden lg:inline">{t('View')}</span>
              </Link>
            </Button>
          </div>
        ),
      },
    ],
    [returnTo, t],
  );

  const totalCount = page?.meta.total;

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-extrabold tracking-tight">{t('Users')}</h1>
            {totalCount !== undefined && !listQuery.error && (
              <p className="rounded-lg border border-border bg-panel px-3 py-1.5 text-xs font-medium tabular-nums text-muted-foreground">
                {t('{{count}} user', { count: totalCount })}
              </p>
            )}
          </div>
          {canCreate ? (
            <Button asChild size="sm">
              <Link to="/admin/users/new" state={{ returnTo }}>
                <UserPlusIcon className="size-4" aria-hidden="true" />
                {t('New employee')}
              </Link>
            </Button>
          ) : null}
        </div>
        <p className="text-sm text-muted-foreground">
          {t('Browse customer and employee accounts, roles and account statuses.')}
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="users-search" className="text-xs">
            {t('Search')}
          </Label>
          <Input
            id="users-search"
            placeholder={t('Name or email…')}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="w-60"
          />
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="users-role" className="text-xs">
            {t('Role')}
          </Label>
          <Select
            value={query.role ?? ALL}
            onValueChange={(value) =>
              update({ role: value === ALL ? undefined : (value as ListUsersRole), page: 1 })
            }
          >
            <SelectTrigger id="users-role" className="h-11 w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('All roles')}</SelectItem>
              {USER_ROLES.map((role) => (
                <SelectItem key={role} value={role}>
                  {getRoleLabel(role, t)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="users-status" className="text-xs">
            {t('Status')}
          </Label>
          <Select
            value={query.status ?? ALL}
            onValueChange={(value) =>
              update({ status: value === ALL ? undefined : (value as ListUsersStatus), page: 1 })
            }
          >
            <SelectTrigger id="users-status" className="h-11 w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('All statuses')}</SelectItem>
              {USER_STATUSES.map((status) => (
                <SelectItem key={status} value={status}>
                  {/* i18n-dynamic */ t(USER_STATUS_LABELS[status])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {hasFilters && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearchInput('');
              update({ q: undefined, role: undefined, status: undefined, page: 1 });
            }}
          >
            <RotateCcwIcon className="size-4" aria-hidden="true" />
            {t('Clear filters')}
          </Button>
        )}
      </div>

      <DataTable
        columns={columns}
        data={page?.data}
        label={t('Users')}
        isLoading={listQuery.isLoading}
        error={listQuery.error}
        onRetry={() => void listQuery.refetch()}
        emptyMessage={hasFilters ? t('No users match your filters.') : t('No users found.')}
        sorting={[{ id: query.sort.id, desc: query.sort.desc }]}
        onSortingChange={(sorting: SortingState) => {
          const next = sorting[0] ?? DEFAULT_USER_SORT;
          update({ sort: next as UsersQuery['sort'], page: 1 });
        }}
        pagination={{ pageIndex: query.page - 1, pageSize: PAGE_SIZE }}
        onPaginationChange={(p) => update({ page: p.pageIndex + 1 })}
        rowCount={page?.meta.total ?? 0}
        getRowId={(row) => row.id}
      />
    </div>
  );
}
