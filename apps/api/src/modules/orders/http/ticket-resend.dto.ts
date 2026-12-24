import { successResponseSchema } from '@/common/responses';
import { ticketEmailReceiptSchema } from '@repo/contracts';
import type { z } from 'zod';

export const ticketEmailReceiptResponseSchema = successResponseSchema(
  ticketEmailReceiptSchema,
  'TicketEmailReceiptResponse',
);
export type TicketEmailReceiptResponse = z.infer<typeof ticketEmailReceiptResponseSchema>;
