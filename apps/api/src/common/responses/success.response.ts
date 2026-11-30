import { successResponseSchema as responseSchema } from '@repo/contracts';
import { z } from '@/openapi/zod';

export function successResponseSchema(data: z.ZodType, name: string) {
  return z.object(responseSchema(data).shape).openapi(name);
}
