import type { Experience } from '@repo/contracts';

export const ROOM_STATUSES = ['draft', 'active', 'inactive', 'closed'] as const;
export type RoomStatus = (typeof ROOM_STATUSES)[number];

export type Room = {
  id: string;
  cinemaId: string;
  code: string;
  name: string;
  experiences: Experience[];
  supports3D: boolean;
  status: RoomStatus;
  createdAt: Date;
  updatedAt: Date;
};

export const ROOM_SORT_FIELDS = ['createdAt', 'code', 'name'] as const;
export type RoomSortField = (typeof ROOM_SORT_FIELDS)[number];

/** Fields an admin may write directly. Cinema, status, id and timestamps are managed separately. */
export const ROOM_EDITABLE_FIELDS = [
  'code',
  'name',
  'experiences',
  'supports3D',
] as const satisfies readonly (keyof Room)[];
export type RoomEditableField = (typeof ROOM_EDITABLE_FIELDS)[number];

export type RoomFields = Pick<Room, RoomEditableField>;
export type NewRoom = RoomFields;
export type RoomChanges = Partial<RoomFields> & { status?: RoomStatus };

export type ListRoomsParams = {
  cinemaId: string;
  page: number;
  limit: number;
  q?: string;
  status?: RoomStatus;
  experience?: Experience;
  supports3D?: boolean;
  sort: `${RoomSortField}:${'asc' | 'desc'}`[];
};

export function normalizeRoomCode(code: string): string {
  return code.trim().toUpperCase();
}
