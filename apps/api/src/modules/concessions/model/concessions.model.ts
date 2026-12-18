import type { ConcessionType } from '@repo/contracts';
export const CONCESSION_STATUSES = ['active', 'inactive'] as const;
export type ConcessionStatus = (typeof CONCESSION_STATUSES)[number];

/** Maximum 32-bit signed integer stored by PostgreSQL `integer` for VND prices. */
export const CONCESSION_MAX_PRICE = 2_147_483_647;

export type Concession = {
  id: string;
  type: ConcessionType;
  code: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  price: number;
  status: ConcessionStatus;
  createdAt: Date;
  updatedAt: Date;
};

export type CinemaConcession = {
  cinemaId: string;
  concessionId: string;
  active: boolean;
  /** Null uses the catalog price. Zero is a valid override. */
  priceOverride: number | null;
  createdAt: Date;
  updatedAt: Date;
};

export type CinemaConcessionOffering = CinemaConcession & {
  type: ConcessionType;
  code: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  catalogPrice: number;
  concessionStatus: ConcessionStatus;
  /** Effective selling price at this cinema (`priceOverride ?? catalogPrice`); 0 is valid. */
  effectivePrice: number;
};

export type PublicCinemaConcession = {
  id: string;
  type: ConcessionType;
  code: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  /** Effective selling price at this cinema; 0 is valid. */
  effectivePrice: number;
};

export const CINEMA_CONCESSION_EDITABLE_FIELDS = [
  'active',
  'priceOverride',
] as const satisfies readonly (keyof CinemaConcession)[];
export type CinemaConcessionEditableField = (typeof CINEMA_CONCESSION_EDITABLE_FIELDS)[number];

export type UpsertCinemaConcessionInput = Pick<CinemaConcession, CinemaConcessionEditableField>;

export type ListCinemaConcessionsParams = {
  page: number;
  limit: number;
};

export type ListPublicCinemaConcessionsParams = {
  type?: ConcessionType;
  page: number;
  limit: number;
};

export const CONCESSION_SORT_FIELDS = ['createdAt', 'code', 'name', 'price'] as const;
export type ConcessionSortField = (typeof CONCESSION_SORT_FIELDS)[number];

/** Catalog fields an admin may write directly. Status, id and timestamps are managed separately. */
export const CONCESSION_EDITABLE_FIELDS = [
  'code',
  'type',
  'name',
  'description',
  'imageUrl',
  'price',
] as const satisfies readonly (keyof Concession)[];
export type ConcessionEditableField = (typeof CONCESSION_EDITABLE_FIELDS)[number];

export type ConcessionFields = Pick<Concession, ConcessionEditableField>;

export type NewConcession = Pick<Concession, 'code' | 'name' | 'price'> & {
  type?: ConcessionType;
  description?: string | null;
  imageUrl?: string | null;
  status?: ConcessionStatus;
};

export type ConcessionChanges = Partial<ConcessionFields> & { status?: ConcessionStatus };

export type ListConcessionsParams = {
  page: number;
  limit: number;
  q?: string;
  type?: ConcessionType;
  status?: ConcessionStatus;
  sort: `${ConcessionSortField}:${'asc' | 'desc'}`[];
};

export function normalizeConcessionCode(code: string): string {
  return code.trim().toUpperCase();
}
