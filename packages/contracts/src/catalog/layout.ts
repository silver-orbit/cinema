import { z } from 'zod';

export const MAX_GRID_ROWS = 30;
export const MAX_GRID_COLS = 50;
export const MAX_LAYOUT_SEATS = MAX_GRID_ROWS * MAX_GRID_COLS;

export const seatTypeCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .max(32)
  .regex(/^[A-Z][A-Z0-9_]*$/);
