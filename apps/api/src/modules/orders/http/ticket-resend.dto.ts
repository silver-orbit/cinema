import { successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { ticketEmailReceiptSchema } from '@repo/contracts';

export const resendTicketsHeadersSchema = z.object({
  'idempotency-key': z
    .uuid()
    .toLowerCase()
    .describe('A new UUID for each resend; reuse it only to retry the same resend.'),
});

export const ticketEmailReceiptResponseSchema = successResponseSchema(
  ticketEmailReceiptSchema,
  'TicketEmailReceiptResponse',
);
export type TicketEmailReceiptResponse = z.infer<typeof ticketEmailReceiptResponseSchema>;
