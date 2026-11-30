import { z } from '@/openapi/zod';

/** `?page=1&limit=20`, limit at most 100. */
export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type PageQuery = z.infer<typeof pageQuerySchema>;

/** What a repository returns for a list; controllers wrap it in PaginatedResponse. */
export type { Page } from '@repo/contracts';

export function toOffset({ page, limit }: PageQuery) {
  return { limit, offset: (page - 1) * limit };
}
