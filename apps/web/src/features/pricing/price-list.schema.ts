import { z } from 'zod';
import type {
  CreatePriceListRequest,
  PriceListDetail,
  UpdatePriceListRequest,
} from '@/api/generated/model';
import { tKey } from '@/i18n';
import { isCalendarDate } from '@/lib/calendar-date';

export const MAX_AMOUNT = 2_147_483_647;
export const WEEKDAY_LABELS = [
  tKey('Monday', 'admin'),
  tKey('Tuesday', 'admin'),
  tKey('Wednesday', 'admin'),
  tKey('Thursday', 'admin'),
  tKey('Friday', 'admin'),
  tKey('Saturday', 'admin'),
  tKey('Sunday', 'admin'),
] as const;

export type PriceListScope = 'chain' | 'cinema';

/** '' (or untouched) keeps the row out of the payload (inherits); '0' means free. */
const amountCell = z
  .string()
  .optional()
  .refine((v) => v === undefined || v === '' || /^\d+$/.test(v), tKey('Whole number only', 'admin'))
  .refine(
    (v) => v === undefined || v === '' || Number(v) <= MAX_AMOUNT,
    tKey('At most 2147483647', 'admin'),
  );

export const priceListFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, tKey('Name the price list', 'admin'))
      .max(200, tKey('At most 200 characters', 'admin')),
    scope: z.enum(['chain', 'cinema']),
    cinemaId: z.string(),
    validFrom: z.string().refine(isCalendarDate, tKey('Pick a valid start date', 'admin')),
    validTo: z
      .string()
      .refine((v) => v === '' || isCalendarDate(v), tKey('Pick a valid end date', 'admin')),
    active: z.boolean(),
    seatPrices: z.record(z.string(), amountCell),
    dimensionSurcharges: z.record(z.string(), amountCell),
    experienceSurcharges: z.record(z.string(), amountCell),
    weekdaySurcharges: z.record(z.string(), amountCell),
  })
  .superRefine((values, ctx) => {
    if (values.scope === 'cinema' && !values.cinemaId) {
      ctx.addIssue({
        code: 'custom',
        path: ['cinemaId'],
        message: tKey('Select a cinema', 'admin'),
      });
    }
    if (
      values.validTo &&
      isCalendarDate(values.validFrom) &&
      isCalendarDate(values.validTo) &&
      values.validTo < values.validFrom
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['validTo'],
        message: tKey('The end date must not be before the start date', 'admin'),
      });
    }
  });

export type PriceListFormValues = z.infer<typeof priceListFormSchema>;

const toAmountMap = <T extends { amount: number }>(items: readonly T[], key: (i: T) => string) =>
  Object.fromEntries(items.map((i) => [key(i), String(i.amount)]));

export function priceListDefaults(detail?: PriceListDetail): PriceListFormValues {
  return {
    name: detail?.name ?? '',
    scope: detail?.cinemaId ? 'cinema' : 'chain',
    cinemaId: detail?.cinemaId ?? '',
    validFrom: detail?.validFrom ?? '',
    validTo: detail?.validTo ?? '',
    active: detail?.active ?? true,
    seatPrices: detail ? toAmountMap(detail.seatPrices, (i) => i.seatTypeCode) : {},
    dimensionSurcharges: detail ? toAmountMap(detail.dimensionSurcharges, (i) => i.dimension) : {},
    experienceSurcharges: detail
      ? toAmountMap(detail.experienceSurcharges, (i) => i.experience)
      : {},
    weekdaySurcharges: detail
      ? toAmountMap(detail.weekdaySurcharges, (i) => String(i.weekday))
      : {},
  };
}

const filled = (rec: Record<string, string | undefined>) =>
  Object.entries(rec)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => [k, Number(v)] as const);

export function toCreatePayload(values: PriceListFormValues): CreatePriceListRequest {
  return {
    name: values.name.trim(),
    cinemaId: values.scope === 'cinema' ? values.cinemaId : null,
    validFrom: values.validFrom,
    validTo: values.validTo === '' ? null : values.validTo,
    active: values.active,
    seatPrices: filled(values.seatPrices).map(([seatTypeCode, amount]) => ({
      seatTypeCode,
      amount,
    })),
    dimensionSurcharges: filled(values.dimensionSurcharges).map(([dimension, amount]) => ({
      dimension: dimension as '2D' | '3D',
      amount,
    })),
    experienceSurcharges: filled(values.experienceSurcharges).map(([experience, amount]) => ({
      experience: experience as 'STANDARD' | 'IMAX' | '4DX' | 'SCREENX',
      amount,
    })),
    weekdaySurcharges: filled(values.weekdaySurcharges).map(([weekday, amount]) => ({
      weekday: Number(weekday) as 1,
      amount,
    })),
  };
}

const groupsEqual = (a: Record<string, string | undefined>, b: Record<string, string>) => {
  const af = filled(a);
  const bf = filled(b);
  return (
    af.length === bf.length && af.every(([k, v]) => bf.some(([k2, v2]) => k === k2 && v === v2))
  );
};

/** PATCH body holding only changed top-level fields and changed groups. */
export function diffPriceList(
  original: PriceListDetail,
  values: PriceListFormValues,
): UpdatePriceListRequest {
  const patch: UpdatePriceListRequest = {};
  if (values.name.trim() !== original.name) patch.name = values.name.trim();
  const cinemaId = values.scope === 'cinema' ? values.cinemaId : null;
  if (cinemaId !== original.cinemaId) patch.cinemaId = cinemaId;
  if (values.validFrom !== original.validFrom) patch.validFrom = values.validFrom;
  const validTo = values.validTo === '' ? null : values.validTo;
  if (validTo !== original.validTo) patch.validTo = validTo;
  if (values.active !== original.active) patch.active = values.active;

  const payload = toCreatePayload(values);
  if (
    !groupsEqual(
      values.seatPrices,
      toAmountMap(original.seatPrices, (i) => i.seatTypeCode),
    )
  ) {
    patch.seatPrices = payload.seatPrices;
  }
  if (
    !groupsEqual(
      values.dimensionSurcharges,
      toAmountMap(original.dimensionSurcharges, (i) => i.dimension),
    )
  ) {
    patch.dimensionSurcharges = payload.dimensionSurcharges;
  }
  if (
    !groupsEqual(
      values.experienceSurcharges,
      toAmountMap(original.experienceSurcharges, (i) => i.experience),
    )
  ) {
    patch.experienceSurcharges = payload.experienceSurcharges;
  }
  if (
    !groupsEqual(
      values.weekdaySurcharges,
      toAmountMap(original.weekdaySurcharges, (i) => String(i.weekday)),
    )
  ) {
    patch.weekdaySurcharges = payload.weekdaySurcharges;
  }
  return patch;
}
