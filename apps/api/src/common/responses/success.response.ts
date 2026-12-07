import { successResponseSchema as responseSchema } from '@repo/contracts';
import { z } from '@/openapi/zod';

export function successResponseSchema<T extends z.ZodType>(data: T, name: string) {
  return z.object(responseSchema(data).shape).openapi(name);
}
