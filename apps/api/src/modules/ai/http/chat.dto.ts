import { successResponseSchema } from '@/common/responses';
import { chatStatusSchema } from '@repo/contracts';
import type { z } from 'zod';

export const chatStatusResponseSchema = successResponseSchema(
  chatStatusSchema,
  'ChatStatusResponse',
);
export type ChatStatusResponse = z.infer<typeof chatStatusResponseSchema>;
