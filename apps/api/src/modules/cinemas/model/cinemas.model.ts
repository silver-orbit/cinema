export const CINEMA_STATUSES = ['draft', 'active', 'inactive', 'closed'] as const;
export type CinemaStatus = (typeof CINEMA_STATUSES)[number];

export type Cinema = {
  id: string;
  name: string;
  slug: string;
  streetAddress: string;
  ward: string;
  province: string;
  phone: string | null;
  status: CinemaStatus;
  createdAt: Date;
  updatedAt: Date;
};
