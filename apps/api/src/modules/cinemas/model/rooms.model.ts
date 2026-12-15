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
