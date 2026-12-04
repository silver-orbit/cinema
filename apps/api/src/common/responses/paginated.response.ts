import { paginatedResponseSchema as responseSchema, paginationMetaSchema } from '@repo/contracts';
import { z } from '@/openapi/zod';

export function paginatedResponseSchema(item: z.ZodType, name: string) {
  return z
    .object({
      ...responseSchema(item).shape,
      meta: z.object(paginationMetaSchema.shape).openapi('PaginationMeta'),
    })
    .openapi(name);
}
