import {
  ListCinemasStatus,
  type CinemaAdmin,
  type ListCinemasParams,
  type ListCinemasSortItem,
} from '@/api/generated/model';

export const PAGE_SIZE = 20;
export const PROVINCE_LOOKUP_LIMIT = 100;

export const SORT_FIELDS = ['createdAt', 'name', 'province'] as const;
export type CinemaSortField = (typeof SORT_FIELDS)[number];

export const DEFAULT_CINEMA_SORT: { id: CinemaSortField; desc: boolean } = {
  id: 'createdAt',
  desc: true,
};

const VALID_STATUSES = new Set<string>(Object.values(ListCinemasStatus));

export type CinemasQuery = {
  q?: string;
  status?: ListCinemasStatus;
  province?: string;
  page: number;
  sort: { id: CinemaSortField; desc: boolean };
};

function parseStatus(value: string | null): ListCinemasStatus | undefined {
  return value && VALID_STATUSES.has(value) ? (value as ListCinemasStatus) : undefined;
}

function parseSort(value: string | null): CinemasQuery['sort'] {
  if (!value) return DEFAULT_CINEMA_SORT;
  const desc = value.startsWith('-');
  const id = (desc ? value.slice(1) : value) as CinemaSortField;
  return SORT_FIELDS.includes(id) ? { id, desc } : DEFAULT_CINEMA_SORT;
}

export function parseCinemasParams(params: URLSearchParams): CinemasQuery {
  const page = Number(params.get('page'));
  const q = params.get('q')?.trim();
  const province = params.get('province')?.trim();
  return {
    q: q ? q.slice(0, 100) : undefined,
    status: parseStatus(params.get('status')),
    province: province ? province.slice(0, 100) : undefined,
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    sort: parseSort(params.get('sort')),
  };
}

/** Back to URL params, omitting values equal to the defaults. */
export function serializeCinemasParams(query: CinemasQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.status) params.set('status', query.status);
  if (query.province) params.set('province', query.province);
  if (query.page > 1) params.set('page', String(query.page));
  if (query.sort.id !== DEFAULT_CINEMA_SORT.id || query.sort.desc !== DEFAULT_CINEMA_SORT.desc) {
    params.set('sort', `${query.sort.desc ? '-' : ''}${query.sort.id}`);
  }
  return params;
}

export function toListCinemasParams(query: CinemasQuery): ListCinemasParams {
  return {
    page: query.page,
    limit: PAGE_SIZE,
    q: query.q,
    status: query.status,
    province: query.province,
    sort: [`${query.sort.id}:${query.sort.desc ? 'desc' : 'asc'}` as ListCinemasSortItem],
  };
}

/** Accepts only same-origin paths within `/admin/cinemas` so Back cannot redirect outside. */
export function sanitizeCinemasReturnTo(value: unknown): string {
  if (typeof value !== 'string') return '/admin/cinemas';
  if (value === '/admin/cinemas' || value.startsWith('/admin/cinemas?')) return value;
  return '/admin/cinemas';
}

/** Returns sorted unique province names, preserving the currently selected URL filter if present. */
export function extractAdminProvinces(
  cinemas: readonly Pick<CinemaAdmin, 'province'>[],
  selectedProvince?: string,
): string[] {
  const provinces = new Set<string>();
  for (const cinema of cinemas) {
    const trimmed = cinema.province.trim();
    if (trimmed) provinces.add(trimmed);
  }
  const selected = selectedProvince?.trim();
  if (selected) provinces.add(selected);

  return Array.from(provinces).sort((a, b) => a.localeCompare(b));
}
