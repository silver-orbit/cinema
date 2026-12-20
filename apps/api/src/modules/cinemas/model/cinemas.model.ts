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

export const CINEMA_SORT_FIELDS = ['createdAt', 'name', 'province'] as const;
export type CinemaSortField = (typeof CINEMA_SORT_FIELDS)[number];

/** Fields an admin may write directly. Status, id and timestamps are managed separately. */
export const CINEMA_EDITABLE_FIELDS = [
  'name',
  'slug',
  'streetAddress',
  'ward',
  'province',
  'phone',
] as const satisfies readonly (keyof Cinema)[];
export type CinemaEditableField = (typeof CINEMA_EDITABLE_FIELDS)[number];

export type CinemaFields = Pick<Cinema, CinemaEditableField>;
export type NewCinema = Omit<CinemaFields, 'phone'> & { phone?: string | null };
export type CinemaChanges = Partial<CinemaFields> & { status?: CinemaStatus };

export type ListCinemasParams = {
  page: number;
  limit: number;
  cinemaId?: string;
  q?: string;
  status?: CinemaStatus;
  province?: string;
  sort: `${CinemaSortField}:${'asc' | 'desc'}`[];
};
