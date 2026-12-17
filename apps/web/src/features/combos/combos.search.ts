import {
  ListCombosStatus,
  type ListCombosParams,
  type ListCombosSortItem,
} from '@/api/generated/model';

export const PAGE_SIZE = 20;

export const SORT_FIELDS = ['createdAt', 'code', 'name', 'price'] as const;
export type ComboSortField = (typeof SORT_FIELDS)[number];

export const DEFAULT_COMBO_SORT: { id: ComboSortField; desc: boolean } = {
  id: 'createdAt',
  desc: true,
};

const VALID_STATUSES = new Set<string>(Object.values(ListCombosStatus));

export type CombosQuery = {
  q?: string;
  status?: ListCombosStatus;
  page: number;
  sort: { id: ComboSortField; desc: boolean };
};

function parseStatus(value: string | null): ListCombosStatus | undefined {
  return value && VALID_STATUSES.has(value) ? (value as ListCombosStatus) : undefined;
}

function parseSort(value: string | null): CombosQuery['sort'] {
  if (!value) return DEFAULT_COMBO_SORT;
  const desc = value.startsWith('-');
  const id = (desc ? value.slice(1) : value) as ComboSortField;
  return SORT_FIELDS.includes(id) ? { id, desc } : DEFAULT_COMBO_SORT;
}

export function parseCombosParams(params: URLSearchParams): CombosQuery {
  const page = Number(params.get('page'));
  const q = params.get('q')?.trim();
  return {
    q: q ? q.slice(0, 100) : undefined,
    status: parseStatus(params.get('status')),
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    sort: parseSort(params.get('sort')),
  };
}

/** Back to URL params, omitting values equal to the defaults. */
export function serializeCombosParams(query: CombosQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.status) params.set('status', query.status);
  if (query.page > 1) params.set('page', String(query.page));
  if (query.sort.id !== DEFAULT_COMBO_SORT.id || query.sort.desc !== DEFAULT_COMBO_SORT.desc) {
    params.set('sort', `${query.sort.desc ? '-' : ''}${query.sort.id}`);
  }
  return params;
}

export function toListCombosParams(query: CombosQuery): ListCombosParams {
  return {
    page: query.page,
    limit: PAGE_SIZE,
    q: query.q,
    status: query.status,
    sort: [`${query.sort.id}:${query.sort.desc ? 'desc' : 'asc'}` as ListCombosSortItem],
  };
}
