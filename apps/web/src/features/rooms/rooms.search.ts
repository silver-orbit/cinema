import {
  ListRoomsStatus,
  type ListRoomsParams,
  type ListRoomsSortItem,
} from '@/api/generated/model';
import { EXPERIENCES } from '@repo/contracts';

export const PAGE_SIZE = 20;

const SORT_FIELDS = ['createdAt', 'code', 'name'] as const;
export type RoomSortField = (typeof SORT_FIELDS)[number];

const DEFAULT_ROOM_SORT: { id: RoomSortField; desc: boolean } = {
  id: 'createdAt',
  desc: true,
};

const VALID_STATUSES = new Set<string>(Object.values(ListRoomsStatus));

export type RoomsQuery = {
  q?: string;
  status?: ListRoomsStatus;
  experience?: (typeof EXPERIENCES)[number];
  /** 'true' = 3D-capable only, 'false' = non-3D only. */
  supports3D?: boolean;
  page: number;
  sort: { id: RoomSortField; desc: boolean };
};

function parseSort(value: string | null): RoomsQuery['sort'] {
  if (!value) return DEFAULT_ROOM_SORT;
  const desc = value.startsWith('-');
  const id = (desc ? value.slice(1) : value) as RoomSortField;
  return SORT_FIELDS.includes(id) ? { id, desc } : DEFAULT_ROOM_SORT;
}

export function parseRoomsParams(params: URLSearchParams): RoomsQuery {
  const page = Number(params.get('page'));
  const q = params.get('q')?.trim();
  const status = params.get('status');
  const experience = params.get('experience');
  const supports3D = params.get('supports3D');
  return {
    q: q ? q.slice(0, 100) : undefined,
    status: status && VALID_STATUSES.has(status) ? (status as ListRoomsStatus) : undefined,
    experience: (EXPERIENCES as readonly string[]).includes(experience ?? '')
      ? (experience as RoomsQuery['experience'])
      : undefined,
    supports3D: supports3D === 'true' ? true : supports3D === 'false' ? false : undefined,
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    sort: parseSort(params.get('sort')),
  };
}

/** Back to URL params, omitting values equal to the defaults. */
export function serializeRoomsParams(query: RoomsQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.status) params.set('status', query.status);
  if (query.experience) params.set('experience', query.experience);
  if (query.supports3D !== undefined) params.set('supports3D', String(query.supports3D));
  if (query.page > 1) params.set('page', String(query.page));
  if (query.sort.id !== DEFAULT_ROOM_SORT.id || query.sort.desc !== DEFAULT_ROOM_SORT.desc) {
    params.set('sort', `${query.sort.desc ? '-' : ''}${query.sort.id}`);
  }
  return params;
}

export function toListRoomsParams(query: RoomsQuery): ListRoomsParams {
  return {
    page: query.page,
    limit: PAGE_SIZE,
    q: query.q,
    status: query.status,
    experience: query.experience as ListRoomsParams['experience'],
    supports3D: query.supports3D,
    sort: [`${query.sort.id}:${query.sort.desc ? 'desc' : 'asc'}` as ListRoomsSortItem],
  };
}
