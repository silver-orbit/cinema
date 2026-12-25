import { successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { refundViewSchema, type RefundView } from '@repo/contracts';
import { refundForOwner, type Refund } from '../model/refunds.model';

export const refundParamsSchema = z.object({
  id: z.uuid().toLowerCase(),
  refundId: z.uuid().toLowerCase(),
});
export const refundResponseSchema = successResponseSchema(refundViewSchema, 'RefundResponse');
export type RefundResponse = z.infer<typeof refundResponseSchema>;

export function toRefundView(refund: Refund): RefundView {
  const { createdAt, completedAt, ...view } = refundForOwner(refund);
  return {
    ...view,
    createdAt: createdAt.toISOString(),
    completedAt: completedAt?.toISOString() ?? null,
  };
}
