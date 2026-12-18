import type { CinemaPublic } from '@/api/generated/model';

export const CINEMAS_PAGE_SIZE = 12;
export const MAX_CINEMA_QUERY_LENGTH = 100;

export type CinemaListQuery = {
  q: string;
  province: string;
  page: number;
};

/** Parses `q`, `province`, and `page` from URL search params with safe defaults. */
export function parseCinemaListQuery(searchParams: URLSearchParams): CinemaListQuery {
  const q = (searchParams.get('q') ?? '').trim().slice(0, MAX_CINEMA_QUERY_LENGTH);
  const province = (searchParams.get('province') ?? '').trim().slice(0, MAX_CINEMA_QUERY_LENGTH);
  const rawPage = searchParams.get('page');
  const parsedPage = rawPage && /^\d+$/.test(rawPage) ? Number(rawPage) : 1;
  const page = parsedPage >= 1 ? parsedPage : 1;

  return { q, province, page };
}

/** Builds clean URL search params, omitting blank filters and default page 1. */
export function buildCinemaSearchParams(query: CinemaListQuery): URLSearchParams {
  const params = new URLSearchParams();
  const q = query.q.trim().slice(0, MAX_CINEMA_QUERY_LENGTH);
  const province = query.province.trim().slice(0, MAX_CINEMA_QUERY_LENGTH);

  if (q) params.set('q', q);
  if (province) params.set('province', province);
  if (query.page > 1) params.set('page', String(query.page));

  return params;
}

/** Formats street address, ward, and province into a single readable address line. */
export function formatCinemaAddress(
  cinema: Pick<CinemaPublic, 'streetAddress' | 'ward' | 'province'>,
): string {
  return [cinema.streetAddress, cinema.ward, cinema.province]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(', ');
}

/** Returns sorted unique province names, preserving the currently selected URL filter if present. */
export function extractProvinces(
  cinemas: readonly Pick<CinemaPublic, 'province'>[],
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
