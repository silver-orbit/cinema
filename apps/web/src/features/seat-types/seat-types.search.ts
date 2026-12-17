import type { ListSeatTypesParams, ListSeatTypesSortItem } from '@/api/generated/model';

export const PAGE_SIZE = 20;

export const SORT_FIELDS = ['code', 'name', 'width', 'maxOccupancy', 'createdAt'] as const;
export type SortField = (typeof SORT_FIELDS)[number];

const DEFAULT_SORT: { id: SortField; desc: boolean } = { id: 'code', desc: false };

export type SeatTypesQuery = {
  q?: string;
  page: number;
  width?: number;
  maxOccupancy?: number;
  sort: { id: SortField; desc: boolean };
};

function dimension(value: string | null): number | undefined {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 4 ? n : undefined;
}

function parseSort(value: string | null): SeatTypesQuery['sort'] {
  if (!value) return DEFAULT_SORT;
  const desc = value.startsWith('-');
  const id = (desc ? value.slice(1) : value) as SortField;
  return SORT_FIELDS.includes(id) ? { id, desc } : DEFAULT_SORT;
}

export function parseSeatTypesParams(params: URLSearchParams): SeatTypesQuery {
  const page = Number(params.get('page'));
  const q = params.get('q')?.trim();
  return {
    q: q ? q.slice(0, 100) : undefined,
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    width: dimension(params.get('width')),
    maxOccupancy: dimension(params.get('maxOccupancy')),
    sort: parseSort(params.get('sort')),
  };
}

/** Back to params, omitting values equal to the defaults. */
export function serializeSeatTypesParams(query: SeatTypesQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.page > 1) params.set('page', String(query.page));
  if (query.width !== undefined) params.set('width', String(query.width));
  if (query.maxOccupancy !== undefined) params.set('maxOccupancy', String(query.maxOccupancy));
  if (query.sort.id !== DEFAULT_SORT.id || query.sort.desc !== DEFAULT_SORT.desc) {
    params.set('sort', `${query.sort.desc ? '-' : ''}${query.sort.id}`);
  }
  return params;
}

export function toListSeatTypesParams(query: SeatTypesQuery): ListSeatTypesParams {
  return {
    page: query.page,
    limit: PAGE_SIZE,
    q: query.q,
    width: query.width,
    maxOccupancy: query.maxOccupancy,
    sort: [`${query.sort.id}:${query.sort.desc ? 'desc' : 'asc'}` as ListSeatTypesSortItem],
  };
}
