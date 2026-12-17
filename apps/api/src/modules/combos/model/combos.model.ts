export const COMBO_STATUSES = ['active', 'inactive'] as const;
export type ComboStatus = (typeof COMBO_STATUSES)[number];

/** Maximum 32-bit signed integer stored by PostgreSQL `integer` for VND prices. */
export const COMBO_MAX_PRICE = 2_147_483_647;

export type Combo = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  price: number;
  status: ComboStatus;
  createdAt: Date;
  updatedAt: Date;
};

export type CinemaCombo = {
  cinemaId: string;
  comboId: string;
  active: boolean;
  /** Null uses the catalog price. Zero is a valid override. */
  priceOverride: number | null;
  createdAt: Date;
  updatedAt: Date;
};

export type CinemaComboOffering = CinemaCombo & {
  code: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  catalogPrice: number;
  comboStatus: ComboStatus;
  /** Effective selling price at this cinema (`priceOverride ?? catalogPrice`); 0 is valid. */
  effectivePrice: number;
};

export type PublicCinemaCombo = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  /** Effective selling price at this cinema; 0 is valid. */
  effectivePrice: number;
};

export const CINEMA_COMBO_EDITABLE_FIELDS = [
  'active',
  'priceOverride',
] as const satisfies readonly (keyof CinemaCombo)[];
export type CinemaComboEditableField = (typeof CINEMA_COMBO_EDITABLE_FIELDS)[number];

export type UpsertCinemaComboInput = Pick<CinemaCombo, CinemaComboEditableField>;

export type ListCinemaCombosParams = {
  page: number;
  limit: number;
};

export type ListPublicCinemaCombosParams = {
  page: number;
  limit: number;
};

export const COMBO_SORT_FIELDS = ['createdAt', 'code', 'name', 'price'] as const;
export type ComboSortField = (typeof COMBO_SORT_FIELDS)[number];

/** Catalog fields an admin may write directly. Status, id and timestamps are managed separately. */
export const COMBO_EDITABLE_FIELDS = [
  'code',
  'name',
  'description',
  'imageUrl',
  'price',
] as const satisfies readonly (keyof Combo)[];
export type ComboEditableField = (typeof COMBO_EDITABLE_FIELDS)[number];

export type ComboFields = Pick<Combo, ComboEditableField>;

export type NewCombo = Pick<Combo, 'code' | 'name' | 'price'> & {
  description?: string | null;
  imageUrl?: string | null;
  status?: ComboStatus;
};

export type ComboChanges = Partial<ComboFields> & { status?: ComboStatus };

export type ListCombosParams = {
  page: number;
  limit: number;
  q?: string;
  status?: ComboStatus;
  sort: `${ComboSortField}:${'asc' | 'desc'}`[];
};

export function normalizeComboCode(code: string): string {
  return code.trim().toUpperCase();
}
