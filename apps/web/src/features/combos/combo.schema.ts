import { z } from 'zod';
import {
  ComboStatus,
  type Combo,
  type CreateComboRequest,
  type UpdateComboRequest,
} from '@/api/generated/model';

export const COMBO_MAX_PRICE = 2_147_483_647;

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isPreviewableImageUrl(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && isValidHttpUrl(trimmed);
}

/** Validates a non-negative integer VND amount, rejecting negatives and decimals. */
export function parseVndPrice(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const amount = Number(trimmed);
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > COMBO_MAX_PRICE) return null;
  return amount;
}

export const comboFormSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'Combo code is required')
    .max(50, 'Combo code must be at most 50 characters')
    .refine((v) => !v.includes('\0'), 'Must not contain a NUL character'),
  name: z
    .string()
    .trim()
    .min(1, 'Combo name is required')
    .max(200, 'Combo name must be at most 200 characters')
    .refine((v) => !v.includes('\0'), 'Must not contain a NUL character'),
  description: z
    .string()
    .trim()
    .max(2000, 'Description must be at most 2000 characters')
    .refine((v) => !v.includes('\0'), 'Must not contain a NUL character'),
  imageUrl: z
    .string()
    .trim()
    .max(2048, 'Image URL must be at most 2048 characters')
    .refine((v) => v === '' || isValidHttpUrl(v), 'Use a valid http:// or https:// URL'),
  price: z
    .string()
    .trim()
    .min(1, 'Default price is required')
    .superRefine((value, ctx) => {
      if (value.startsWith('-')) {
        ctx.addIssue({
          code: 'custom',
          message: 'Price must be a non-negative whole number in VND',
        });
        return;
      }
      if (/[.,]/.test(value)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Price must be a whole number in VND without decimals',
        });
        return;
      }
      if (!/^\d+$/.test(value)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Enter a whole number in VND (digits only)',
        });
        return;
      }
      const parsed = Number(value);
      if (!Number.isSafeInteger(parsed) || parsed > COMBO_MAX_PRICE) {
        ctx.addIssue({
          code: 'custom',
          message: `Price must be at most ${COMBO_MAX_PRICE.toLocaleString('en-US')} VND`,
        });
      }
    }),
  status: z.enum([ComboStatus.active, ComboStatus.inactive]),
});

export type ComboFormValues = z.infer<typeof comboFormSchema>;

export const EMPTY_COMBO_FORM_VALUES: ComboFormValues = {
  code: '',
  name: '',
  description: '',
  imageUrl: '',
  price: '',
  status: ComboStatus.active,
};

export function comboToFormValues(combo: Combo): ComboFormValues {
  return {
    code: combo.code,
    name: combo.name,
    description: combo.description ?? '',
    imageUrl: combo.imageUrl ?? '',
    price: String(combo.price),
    status: combo.status,
  };
}

export function toCreateComboRequest(values: ComboFormValues): CreateComboRequest {
  const payload: CreateComboRequest = {
    code: values.code.trim().toUpperCase(),
    name: values.name.trim(),
    price: Number(values.price.trim()),
    status: values.status,
  };
  const description = values.description.trim();
  if (description.length > 0) payload.description = description;
  const imageUrl = values.imageUrl.trim();
  if (imageUrl.length > 0) payload.imageUrl = imageUrl;
  return payload;
}

/**
 * Only sends modified fields. Note: backend `updateComboBodySchema` accepts `null`
 * to clear `imageUrl`, though OpenAPI generated `string | undefined` for `httpUrl.nullable()`.
 */
export function diffComboUpdate(current: Combo, values: ComboFormValues): UpdateComboRequest {
  const patch: UpdateComboRequest = {};

  const code = values.code.trim().toUpperCase();
  if (code !== current.code) patch.code = code;

  const name = values.name.trim();
  if (name !== current.name) patch.name = name;

  const description = values.description.trim() || null;
  if (description !== current.description) patch.description = description;

  const imageUrl = values.imageUrl.trim() || null;
  if (imageUrl !== current.imageUrl) {
    patch.imageUrl = imageUrl as unknown as string;
  }

  const price = Number(values.price.trim());
  if (price !== current.price) patch.price = price;

  if (values.status !== current.status) patch.status = values.status;

  return patch;
}
