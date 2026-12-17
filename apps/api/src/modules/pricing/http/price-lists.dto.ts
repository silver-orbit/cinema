import { DIMENSIONS, EXPERIENCES, seatTypeCodeSchema, WEEKDAYS } from '@repo/contracts';
import { pageQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import {
  PRICE_LIST_SCOPES,
  type PriceList,
  type PriceListDetail,
} from '../model/price-lists.model';

const name = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => !value.includes('\0'), 'Must not contain a NUL character');

/** PostgreSQL has no year 0000, which z.iso.date() would accept. */
const businessDate = z.iso
  .date()
  .refine((value) => !value.startsWith('0000'), 'Year must be 0001 or later');

/** Whole VND, within PostgreSQL integer. */
const amount = z.int().min(0).max(2_147_483_647);

/** Rejects a group that names the same key twice. */
const uniqueBy =
  <K extends string>(key: K) =>
  (rows: Record<K, unknown>[]) =>
    new Set(rows.map((row) => row[key])).size === rows.length;



const components = {
  seatPrices: z
    .array(z.object({ seatTypeCode: seatTypeCodeSchema, amount }))
    .max(100)
    .refine(uniqueBy('seatTypeCode'), 'Must not repeat a seat type')
    .describe('Base price of each seat type. A cinema list falls back to the chain for the rest.'),
  dimensionSurcharges: z
    .array(z.object({ dimension: z.enum(DIMENSIONS), amount }))
    .max(DIMENSIONS.length)
    .refine(uniqueBy('dimension'), 'Must not repeat a dimension')
    .describe('Per occupant of the seat.'),
  experienceSurcharges: z
    .array(z.object({ experience: z.enum(EXPERIENCES), amount }))
    .max(EXPERIENCES.length)
    .refine(uniqueBy('experience'), 'Must not repeat an experience')
    .describe('Per occupant of the seat.'),
  weekdaySurcharges: z
    .array(z.object({ weekday: z.literal(WEEKDAYS), amount }))
    .max(WEEKDAYS.length)
    .refine(uniqueBy('weekday'), 'Must not repeat a weekday')
    .describe('ISO weekday of the business date, Monday = 1. Added once per seat.'),
};

const fields = {
  name,
  cinemaId: z.uuid().toLowerCase().nullable().describe('null applies to the whole chain.'),
  validFrom: businessDate.describe('First business date, inclusive.'),
  validTo: businessDate.nullable().describe('Last business date, inclusive; null never ends.'),
  active: z.boolean(),
};

/** Unknown keys are dropped, so rows cannot name their parent list. Omitted groups start empty and an omitted validTo never ends. */
export const createPriceListBodySchema = z
  .object({ ...fields, ...components })
  .partial({
    validTo: true,
    active: true,
    seatPrices: true,
    dimensionSurcharges: true,
    experienceSurcharges: true,
    weekdaySurcharges: true,
  })
  .refine((body) => body.validTo == null || body.validFrom <= body.validTo, {
    message: 'validTo must be on or after validFrom',
    path: ['validTo'],
  })
  .openapi('CreatePriceListRequest');
export type CreatePriceListBody = z.infer<typeof createPriceListBodySchema>;

/** A missing field or group is kept; a sent group replaces its rows and [] clears it. */
export const updatePriceListBodySchema = z
  .object({ ...fields, ...components })
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Send at least one field',
  })
  .openapi('UpdatePriceListRequest');
export type UpdatePriceListBody = z.infer<typeof updatePriceListBodySchema>;

export const listPriceListsQuerySchema = pageQuerySchema.extend({
  cinemaId: z.uuid().toLowerCase().optional().describe('Lists of one cinema.'),
  scope: z
    .enum(PRICE_LIST_SCOPES)
    .optional()
    .describe('chain for chain-wide lists, cinema for every cinema list.'),
  // Not z.coerce.boolean(): it reads the string 'false' as true.
  active: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional()
    .openapi({ type: 'boolean' }),
  date: businessDate.optional().describe('Lists whose range contains this business date.'),
});
export type ListPriceListsQuery = z.infer<typeof listPriceListsQuerySchema>;

const priceListFields = {
  id: z.uuid(),
  cinemaId: z.uuid().nullable(),
  name: z.string(),
  validFrom: z.iso.date(),
  validTo: z.iso.date().nullable(),
  active: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
};

const priceListSchema = z.object(priceListFields).openapi('PriceList');
type PriceListDto = z.infer<typeof priceListSchema>;

const priceListDetailSchema = z
  .object({
    ...priceListFields,
    seatPrices: z.array(z.object({ seatTypeCode: z.string(), amount: z.int() })),
    dimensionSurcharges: z.array(z.object({ dimension: z.enum(DIMENSIONS), amount: z.int() })),
    experienceSurcharges: z.array(z.object({ experience: z.enum(EXPERIENCES), amount: z.int() })),
    weekdaySurcharges: z.array(z.object({ weekday: z.literal(WEEKDAYS), amount: z.int() })),
  })
  .openapi('PriceListDetail');
type PriceListDetailDto = z.infer<typeof priceListDetailSchema>;

export const priceListPageResponseSchema = paginatedResponseSchema(
  priceListSchema,
  'PriceListPage',
);
export const priceListDetailResponseSchema = successResponseSchema(
  priceListDetailSchema,
  'PriceListDetailResponse',
);
export type PriceListPageResponse = z.infer<typeof priceListPageResponseSchema>;
export type PriceListDetailResponse = z.infer<typeof priceListDetailResponseSchema>;

/** Whitelists the response fields. */
export function toPriceListDto(list: PriceList): PriceListDto {
  return {
    id: list.id,
    cinemaId: list.cinemaId,
    name: list.name,
    validFrom: list.validFrom,
    validTo: list.validTo,
    active: list.active,
    createdAt: new Date(list.createdAt).toISOString(),
    updatedAt: new Date(list.updatedAt).toISOString(),
  };
}

/** Child rows leave out their parent ID; the list is already the parent. */
export function toPriceListDetailDto(list: PriceListDetail): PriceListDetailDto {
  return {
    ...toPriceListDto(list),
    seatPrices: list.seatPrices.map((r) => ({ seatTypeCode: r.seatTypeCode, amount: r.amount })),
    dimensionSurcharges: list.dimensionSurcharges.map((r) => ({
      dimension: r.dimension,
      amount: r.amount,
    })),
    experienceSurcharges: list.experienceSurcharges.map((r) => ({
      experience: r.experience,
      amount: r.amount,
    })),
    weekdaySurcharges: list.weekdaySurcharges.map((r) => ({
      weekday: r.weekday,
      amount: r.amount,
    })),
  };
}
