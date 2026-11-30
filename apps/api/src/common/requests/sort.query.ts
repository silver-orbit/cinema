import { z } from '@/openapi/zod';

/**
 * `?sort=createdAt:desc&sort=email:asc`. Only `field:asc` / `field:desc` of the listed fields pass.
 * A single value arrives as a string, several as an array.
 */
export function sortQuerySchema(fields: string[], fallback: string[]) {
  const values = fields.flatMap((field) => [`${field}:asc`, `${field}:desc`]) as [
    string,
    ...string[],
  ];

  return z
    .preprocess(
      (value) => (typeof value === 'string' ? [value] : value),
      z.array(z.enum(values)).default(fallback),
    )
    .openapi({ type: 'array', items: { type: 'string', enum: values }, example: fallback });
}

/** Turns validated sort values into Knex orderBy input, using `columns` to map API fields to columns. */
export function toOrderBy(sort: string[], columns: Record<string, string>) {
  return sort.map((value) => {
    const [field, order] = value.split(':');
    return { column: columns[field], order: order as 'asc' | 'desc' };
  });
}
