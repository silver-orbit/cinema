import type { ConcessionType } from '@repo/contracts';
import { z } from 'zod';
import type { CinemaConcession, UpsertCinemaConcessionRequest } from '@/api/generated/model';
import { isUuid } from '@/features/cinemas/cinema.schema';
import { CONCESSION_MAX_PRICE } from '@/features/concessions/concession.schema';
import { tKey } from '@/i18n';

export const CINEMA_CONCESSIONS_PAGE_SIZE = 20;

export const CONCESSION_TYPE_BADGE_STYLES: Record<ConcessionType, string> = {
  food: 'border-amber-500/30 bg-amber-500/15 text-amber-200',
  drink: 'border-sky-500/30 bg-sky-500/15 text-sky-200',
  combo: 'border-primary/30 bg-primary/15 text-primary',
};

export const PRICE_MODES = ['inherit', 'override'] as const;
export type PriceMode = (typeof PRICE_MODES)[number];

export const cinemaConcessionFormSchema = z
  .object({
    concessionId: z.string().refine((v) => isUuid(v), tKey('Select a concession item', 'admin')),
    priceMode: z.enum(PRICE_MODES),
    priceOverride: z.string().trim(),
    active: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (data.priceMode !== 'override') return;

    const value = data.priceOverride;
    if (value.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['priceOverride'],
        message: tKey('Enter a custom price in VND (0 is valid for free items)', 'admin'),
      });
      return;
    }
    if (value.startsWith('-')) {
      ctx.addIssue({
        code: 'custom',
        path: ['priceOverride'],
        message: tKey('Price override must be a non-negative whole number in VND', 'admin'),
      });
      return;
    }
    if (/[.,]/.test(value)) {
      ctx.addIssue({
        code: 'custom',
        path: ['priceOverride'],
        message: tKey('Price override must be a whole number in VND without decimals', 'admin'),
      });
      return;
    }
    if (!/^\d+$/.test(value)) {
      ctx.addIssue({
        code: 'custom',
        path: ['priceOverride'],
        message: tKey('Enter a whole number in VND (digits only)', 'admin'),
      });
      return;
    }
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed > CONCESSION_MAX_PRICE) {
      ctx.addIssue({
        code: 'custom',
        path: ['priceOverride'],
        message: tKey('Price override must be at most 2,147,483,647 VND', 'admin'),
      });
    }
  });

export type CinemaConcessionFormValues = z.infer<typeof cinemaConcessionFormSchema>;

export const EMPTY_CINEMA_CONCESSION_VALUES: CinemaConcessionFormValues = {
  concessionId: '',
  priceMode: 'inherit',
  priceOverride: '',
  active: true,
};

export function offeringToFormValues(offering: CinemaConcession): CinemaConcessionFormValues {
  return {
    concessionId: offering.concessionId,
    priceMode: offering.priceOverride === null ? 'inherit' : 'override',
    priceOverride: offering.priceOverride === null ? '' : String(offering.priceOverride),
    active: offering.active,
  };
}

/**
 * Builds the `PUT /admin/cinemas/:id/concessions/:concessionId` payload:
 * `priceOverride: null` inherits the catalog price; `0` is a valid free override.
 */
export function toUpsertCinemaConcessionRequest(
  values: Pick<CinemaConcessionFormValues, 'priceMode' | 'priceOverride' | 'active'>,
): UpsertCinemaConcessionRequest {
  return {
    active: values.active,
    priceOverride: values.priceMode === 'inherit' ? null : Number(values.priceOverride.trim()),
  };
}

export function hasCinemaConcessionChanges(
  current: Pick<CinemaConcession, 'active' | 'priceOverride'>,
  values: Pick<CinemaConcessionFormValues, 'priceMode' | 'priceOverride' | 'active'>,
): boolean {
  if (values.active !== current.active) return true;
  if (values.priceMode === 'inherit') return current.priceOverride !== null;
  const trimmed = values.priceOverride.trim();
  if (!/^\d+$/.test(trimmed)) return true;
  return Number(trimmed) !== current.priceOverride;
}

export function parseCinemaConcessionsPage(params: URLSearchParams): number {
  const raw = params.get('page');
  if (!raw || !/^\d+$/.test(raw)) return 1;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : 1;
}
