import type { Cinema } from './cinemas.model';
import type { Room } from './rooms.model';

export const CATALOG_CINEMA_SORT_FIELDS = ['name', 'province'] as const;
export type CatalogCinemaSortField = (typeof CATALOG_CINEMA_SORT_FIELDS)[number];

export type CatalogCinema = Pick<
  Cinema,
  'id' | 'name' | 'slug' | 'streetAddress' | 'ward' | 'province' | 'phone'
>;

export type CatalogCinemaRoom = Pick<Room, 'id' | 'name' | 'experiences' | 'supports3D'>;

export type CatalogCinemaDetail = CatalogCinema & {
  rooms: CatalogCinemaRoom[];
};

export type ListCatalogCinemasParams = {
  page: number;
  limit: number;
  q?: string;
  province?: string;
  sort: `${CatalogCinemaSortField}:${'asc' | 'desc'}`[];
};
