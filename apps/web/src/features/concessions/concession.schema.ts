import { CONCESSION_TYPES, type ConcessionType } from '@repo/contracts';
import { z } from 'zod';
import {
  ConcessionStatus,
  type Concession,
  type CreateConcessionRequest,
  type UpdateConcessionRequest,
} from '@/api/generated/model';
import { tKey } from '@/i18n';

export const CONCESSION_MAX_PRICE = 2_147_483_647;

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
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > CONCESSION_MAX_PRICE) return null;
  return amount;
}

export const concessionFormSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, tKey('Concession code is required', 'admin'))
    .max(50, tKey('Concession code must be at most 50 characters', 'admin'))
    .refine((v) => !v.includes('\0'), tKey('Must not contain a NUL character', 'admin')),
  type: z.enum(CONCESSION_TYPES),
  name: z
    .string()
    .trim()
    .min(1, tKey('Concession name is required', 'admin'))
    .max(200, tKey('Concession name must be at most 200 characters', 'admin'))
    .refine((v) => !v.includes('\0'), tKey('Must not contain a NUL character', 'admin')),
  description: z
    .string()
    .trim()
    .max(2000, tKey('Description must be at most 2000 characters', 'admin'))
    .refine((v) => !v.includes('\0'), tKey('Must not contain a NUL character', 'admin')),
  imageUrl: z
    .string()
    .trim()
    .max(2048, tKey('Image URL must be at most 2048 characters', 'admin'))
    .refine(
      (v) => v === '' || isValidHttpUrl(v),
      tKey('Use a valid http:// or https:// URL', 'admin'),
    ),
  price: z
    .string()
    .trim()
    .min(1, tKey('Default price is required', 'admin'))
    .superRefine((value, ctx) => {
      if (value.startsWith('-')) {
        ctx.addIssue({
          code: 'custom',
          message: tKey('Price must be a non-negative whole number in VND', 'admin'),
        });
        return;
      }
      if (/[.,]/.test(value)) {
        ctx.addIssue({
          code: 'custom',
          message: tKey('Price must be a whole number in VND without decimals', 'admin'),
        });
        return;
      }
      if (!/^\d+$/.test(value)) {
        ctx.addIssue({
          code: 'custom',
          message: tKey('Enter a whole number in VND (digits only)', 'admin'),
        });
        return;
      }
      const parsed = Number(value);
      if (!Number.isSafeInteger(parsed) || parsed > CONCESSION_MAX_PRICE) {
        ctx.addIssue({
          code: 'custom',
          message: tKey('Price must be at most 2,147,483,647 VND', 'admin'),
        });
      }
    }),
  status: z.enum([ConcessionStatus.active, ConcessionStatus.inactive]),
});

export type ConcessionFormValues = z.infer<typeof concessionFormSchema>;

export const EMPTY_CONCESSION_FORM_VALUES: ConcessionFormValues = {
  code: '',
  type: 'combo',
  name: '',
  description: '',
  imageUrl: '',
  price: '',
  status: ConcessionStatus.active,
};

export function concessionToFormValues(concession: Concession): ConcessionFormValues {
  return {
    code: concession.code,
    type: concession.type as ConcessionType,
    name: concession.name,
    description: concession.description ?? '',
    imageUrl: concession.imageUrl ?? '',
    price: String(concession.price),
    status: concession.status,
  };
}

export function toCreateConcessionRequest(values: ConcessionFormValues): CreateConcessionRequest {
  const payload: CreateConcessionRequest = {
    code: values.code.trim().toUpperCase(),
    type: values.type,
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
 * Only sends modified fields. Note: backend `updateConcessionBodySchema` accepts `null`
 * to clear `imageUrl`, though OpenAPI generated `string | undefined` for `httpUrl.nullable()`.
 */
export function diffConcessionUpdate(
  current: Concession,
  values: ConcessionFormValues,
): UpdateConcessionRequest {
  const patch: UpdateConcessionRequest = {};

  const code = values.code.trim().toUpperCase();
  if (code !== current.code) patch.code = code;

  if (values.type !== current.type) patch.type = values.type;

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
