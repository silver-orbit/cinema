import { z } from 'zod';

export const paginationMetaSchema = z.object({
  total: z.int(),
  page: z.int(),
  limit: z.int(),
  totalPages: z.int(),
  hasNextPage: z.boolean(),
  hasPreviousPage: z.boolean(),
});

export function paginatedResponseSchema<T extends z.ZodType>(item: T) {
  return z.object({
    success: z.literal(true),
    data: z.array(item),
    meta: paginationMetaSchema,
    message: z.string(),
    timestamp: z.iso.datetime(),
  });
}

/** What a repository returns for a list. */
export type Page<T> = { items: T[]; page: number; limit: number; total: number };

export class PaginationMeta {
  readonly total: number;
  readonly page: number;
  readonly limit: number;
  readonly totalPages: number;
  readonly hasNextPage: boolean;
  readonly hasPreviousPage: boolean;

  constructor(page: number, limit: number, total: number) {
    this.page = page;
    this.limit = limit;
    this.total = total;
    this.totalPages = Math.ceil(total / limit);
    this.hasNextPage = page < this.totalPages;
    this.hasPreviousPage = page > 1;
  }
}

export class PaginatedResponse<T> {
  readonly success = true;
  readonly data: T[];
  readonly meta: PaginationMeta;
  readonly message: string;
  readonly timestamp = new Date().toISOString();

  private constructor(data: T[], meta: PaginationMeta, message: string) {
    this.data = data;
    this.meta = meta;
    this.message = message;
  }

  /** Wraps what a service returns for a list: items → data, the rest → meta. */
  static of<T>({ items, page, limit, total }: Page<T>, message = 'OK'): PaginatedResponse<T> {
    return new PaginatedResponse(items, new PaginationMeta(page, limit, total), message);
  }
}
