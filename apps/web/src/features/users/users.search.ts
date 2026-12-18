import { z } from 'zod';
import {
  ListUsersRole,
  ListUsersStatus,
  type ListUsersParams,
  type ListUsersSortItem,
  type UserAdminRole,
  type UserAdminStatus,
} from '@/api/generated/model';

export const PAGE_SIZE = 20;

export const USER_ROLES = Object.values(ListUsersRole);
export const USER_STATUSES = Object.values(ListUsersStatus);

export const USER_SORT_FIELDS = ['createdAt', 'email', 'fullName'] as const;
export type UserSortField = (typeof USER_SORT_FIELDS)[number];

export const DEFAULT_USER_SORT: { id: UserSortField; desc: boolean } = {
  id: 'createdAt',
  desc: true,
};

export const USER_ROLE_LABELS: Record<UserAdminRole, string> = {
  admin: 'Admin',
  manager: 'Manager',
  staff: 'Staff',
  customer: 'Customer',
};

export const USER_STATUS_LABELS: Record<UserAdminStatus, string> = {
  active: 'Active',
  banned: 'Banned',
};

const ROLE_SET = new Set<string>(USER_ROLES);
const STATUS_SET = new Set<string>(USER_STATUSES);
const uuidSchema = z.uuid();

export type UsersQuery = {
  q?: string;
  role?: ListUsersRole;
  status?: ListUsersStatus;
  page: number;
  sort: { id: UserSortField; desc: boolean };
};

export function isUuid(value: string): boolean {
  return uuidSchema.safeParse(value).success;
}

function parseRole(value: string | null): ListUsersRole | undefined {
  return value && ROLE_SET.has(value) ? (value as ListUsersRole) : undefined;
}

function parseStatus(value: string | null): ListUsersStatus | undefined {
  return value && STATUS_SET.has(value) ? (value as ListUsersStatus) : undefined;
}

function parseSort(value: string | null): UsersQuery['sort'] {
  if (!value) return DEFAULT_USER_SORT;
  const desc = value.startsWith('-');
  const id = (desc ? value.slice(1) : value) as UserSortField;
  return USER_SORT_FIELDS.includes(id) ? { id, desc } : DEFAULT_USER_SORT;
}

export function parseUsersParams(params: URLSearchParams): UsersQuery {
  const page = Number(params.get('page'));
  const q = params.get('q')?.trim();
  return {
    q: q ? q.slice(0, 100) : undefined,
    role: parseRole(params.get('role')),
    status: parseStatus(params.get('status')),
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    sort: parseSort(params.get('sort')),
  };
}

/** Serializes the query back to URLSearchParams, omitting values equal to the defaults. */
export function serializeUsersParams(query: UsersQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.role) params.set('role', query.role);
  if (query.status) params.set('status', query.status);
  if (query.page > 1) params.set('page', String(query.page));
  if (query.sort.id !== DEFAULT_USER_SORT.id || query.sort.desc !== DEFAULT_USER_SORT.desc) {
    params.set('sort', `${query.sort.desc ? '-' : ''}${query.sort.id}`);
  }
  return params;
}

export function toListUsersParams(query: UsersQuery): ListUsersParams {
  return {
    page: query.page,
    limit: PAGE_SIZE,
    ...(query.q ? { q: query.q } : {}),
    ...(query.role ? { role: query.role } : {}),
    ...(query.status ? { status: query.status } : {}),
    sort: [`${query.sort.id}:${query.sort.desc ? 'desc' : 'asc'}` as ListUsersSortItem],
  };
}

/**
 * Validates an internal `/admin/users` return URL passed via navigation state so the
 * detail page's Back link returns to the user's exact filtered/paginated list.
 */
export function resolveUsersReturnTo(state: unknown): string {
  if (
    state &&
    typeof state === 'object' &&
    'returnTo' in state &&
    typeof state.returnTo === 'string'
  ) {
    const candidate = state.returnTo;
    if (candidate === '/admin/users' || candidate.startsWith('/admin/users?')) {
      return candidate;
    }
  }
  return '/admin/users';
}
