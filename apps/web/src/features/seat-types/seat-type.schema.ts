import { z } from 'zod';
import type { SeatType, UpdateSeatTypeRequest } from '@/api/generated/model';
import { tKey } from '@/i18n';

const dimension = z
  .number()
  .int()
  .min(1, tKey('Use 1–4', 'admin'))
  .max(4, tKey('Use 1–4', 'admin'));

export const seatTypeFormSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(1, tKey('Enter a code', 'admin'))
    .max(32, tKey('Use at most 32 characters', 'admin'))
    .regex(
      /^[A-Z][A-Z0-9_]*$/,
      tKey('Start with a letter; use letters, digits and underscores', 'admin'),
    ),
  name: z
    .string()
    .trim()
    .min(1, tKey('Enter a name', 'admin'))
    .max(100, tKey('Use at most 100 characters', 'admin')),
  width: dimension,
  maxOccupancy: dimension,
});

export type SeatTypeFormValues = z.infer<typeof seatTypeFormSchema>;

/** PATCH body: only the fields that differ from the original. */
export function diffSeatType(
  original: SeatType,
  values: SeatTypeFormValues,
): UpdateSeatTypeRequest {
  const patch: UpdateSeatTypeRequest = {};
  // Watched values are raw input; trim like the resolver does so diffs agree.
  const name = values.name.trim();
  if (name !== original.name) patch.name = name;
  if (values.width !== original.width) patch.width = values.width;
  if (values.maxOccupancy !== original.maxOccupancy) patch.maxOccupancy = values.maxOccupancy;
  return patch;
}
