import { z } from '@/openapi/zod';

export const SORT_ORDERS = ['asc', 'desc'] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

/** `createdAt:desc` for field `createdAt`. */
export type SortValue<F extends string> = `${F}:${SortOrder}`;

/** `?sort=createdAt:desc&sort=email:asc`; one value arrives as a string. */
export function sortQuerySchema<F extends string>(fields: readonly F[], fallback: SortValue<F>[]) {
  const values = fields.flatMap((field) => SORT_ORDERS.map((order) => `${field}:${order}`)) as [
    string,
    ...string[],
  ];

  const schema = z
    .preprocess(
      (value) => (typeof value === 'string' ? [value] : value),
      z.array(z.enum(values)).default(fallback),
    )
    .openapi({ type: 'array', items: { type: 'string', enum: values }, example: fallback });
  // z.enum cannot infer the template literal type, so narrow the output here.
  return schema as unknown as z.ZodType<SortValue<F>[]>;
}

/** `columns` maps API fields to columns. */
export function toOrderBy<F extends string>(sort: SortValue<F>[], columns: Record<F, string>) {
  return sort.map((value) => {
    const [field, order] = value.split(':') as [F, SortOrder];
    return { column: columns[field], order };
  });
}
