import { successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { refundViewSchema } from '@repo/contracts';

export const refundParamsSchema = z.object({
  id: z.uuid().toLowerCase(),
  refundId: z.uuid().toLowerCase(),
});
export const refundResponseSchema = successResponseSchema(refundViewSchema, 'RefundResponse');
export type RefundResponse = z.infer<typeof refundResponseSchema>;
