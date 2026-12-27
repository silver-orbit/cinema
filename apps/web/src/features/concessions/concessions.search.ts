import { CONCESSION_TYPES, type ConcessionType } from '@repo/contracts';
import {
  ListConcessionsStatus,
  type ListConcessionsParams,
  type ListConcessionsSortItem,
  type ListConcessionsType,
} from '@/api/generated/model';
import { tKey } from '@/i18n';

export const PAGE_SIZE = 20;

export const SORT_FIELDS = ['createdAt', 'code', 'name', 'price'] as const;
export type ConcessionSortField = (typeof SORT_FIELDS)[number];

export const DEFAULT_CONCESSION_SORT: { id: ConcessionSortField; desc: boolean } = {
  id: 'createdAt',
  desc: true,
};

export const CONCESSION_TYPE_LABELS: Record<ConcessionType, string> = {
  food: tKey('Food', 'admin'),
  drink: tKey('Drink', 'admin'),
  combo: tKey('Combo', 'admin'),
};

const VALID_TYPES = new Set<string>(CONCESSION_TYPES);
const VALID_STATUSES = new Set<string>(Object.values(ListConcessionsStatus));

export type ConcessionsQuery = {
  q?: string;
  type?: ListConcessionsType;
  status?: ListConcessionsStatus;
  page: number;
  sort: { id: ConcessionSortField; desc: boolean };
};

function parseType(value: string | null): ListConcessionsType | undefined {
  return value && VALID_TYPES.has(value) ? (value as ListConcessionsType) : undefined;
}

function parseStatus(value: string | null): ListConcessionsStatus | undefined {
  return value && VALID_STATUSES.has(value) ? (value as ListConcessionsStatus) : undefined;
}

function parseSort(value: string | null): ConcessionsQuery['sort'] {
  if (!value) return DEFAULT_CONCESSION_SORT;
  const desc = value.startsWith('-');
  const id = (desc ? value.slice(1) : value) as ConcessionSortField;
  return SORT_FIELDS.includes(id) ? { id, desc } : DEFAULT_CONCESSION_SORT;
}

export function parseConcessionsParams(params: URLSearchParams): ConcessionsQuery {
  const page = Number(params.get('page'));
  const q = params.get('q')?.trim();
  return {
    q: q ? q.slice(0, 100) : undefined,
    type: parseType(params.get('type')),
    status: parseStatus(params.get('status')),
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    sort: parseSort(params.get('sort')),
  };
}

/** Back to URL params, omitting values equal to the defaults. */
export function serializeConcessionsParams(query: ConcessionsQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.type) params.set('type', query.type);
  if (query.status) params.set('status', query.status);
  if (query.page > 1) params.set('page', String(query.page));
  if (
    query.sort.id !== DEFAULT_CONCESSION_SORT.id ||
    query.sort.desc !== DEFAULT_CONCESSION_SORT.desc
  ) {
    params.set('sort', `${query.sort.desc ? '-' : ''}${query.sort.id}`);
  }
  return params;
}

export function toListConcessionsParams(query: ConcessionsQuery): ListConcessionsParams {
  return {
    page: query.page,
    limit: PAGE_SIZE,
    q: query.q,
    type: query.type,
    status: query.status,
    sort: [`${query.sort.id}:${query.sort.desc ? 'desc' : 'asc'}` as ListConcessionsSortItem],
  };
}
