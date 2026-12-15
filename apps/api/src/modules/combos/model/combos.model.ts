export const COMBO_STATUSES = ['active', 'inactive'] as const;
export type ComboStatus = (typeof COMBO_STATUSES)[number];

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
