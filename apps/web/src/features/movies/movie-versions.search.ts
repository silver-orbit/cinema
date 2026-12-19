import { DIMENSIONS, EXPERIENCES } from '@repo/contracts';
import type { ListMovieVersionsParams } from '@/api/generated/model';

export const PAGE_SIZE = 20;

export type MovieVersionsQuery = {
  status?: 'active' | 'inactive';
  dimension?: (typeof DIMENSIONS)[number];
  experience?: (typeof EXPERIENCES)[number];
  page: number;
};

function page(value: string | null): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

export function parseMovieVersionsParams(params: URLSearchParams): MovieVersionsQuery {
  const status = params.get('status');
  const dimension = params.get('dimension');
  const experience = params.get('experience');
  return {
    status: status === 'active' || status === 'inactive' ? status : undefined,
    dimension: (DIMENSIONS as readonly string[]).includes(dimension ?? '')
      ? (dimension as MovieVersionsQuery['dimension'])
      : undefined,
    experience: (EXPERIENCES as readonly string[]).includes(experience ?? '')
      ? (experience as MovieVersionsQuery['experience'])
      : undefined,
    page: page(params.get('page')),
  };
}

/** Back to params, omitting values equal to the defaults. */
export function serializeMovieVersionsParams(query: MovieVersionsQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.status) params.set('status', query.status);
  if (query.dimension) params.set('dimension', query.dimension);
  if (query.experience) params.set('experience', query.experience);
  if (query.page > 1) params.set('page', String(query.page));
  return params;
}

export function toListMovieVersionsParams(query: MovieVersionsQuery): ListMovieVersionsParams {
  return {
    page: query.page,
    limit: PAGE_SIZE,
    status: query.status,
    dimension: query.dimension,
    experience: query.experience,
  };
}
