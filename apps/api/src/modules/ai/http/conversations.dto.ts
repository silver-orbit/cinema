import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { chatConversationDetailSchema, chatConversationSchema } from '@repo/contracts';
import type { z } from 'zod';

export const conversationPageResponseSchema = paginatedResponseSchema(
  chatConversationSchema,
  'ConversationPageResponse',
);
export type ConversationPageResponse = z.infer<typeof conversationPageResponseSchema>;

export const conversationResponseSchema = successResponseSchema(
  chatConversationSchema,
  'ConversationResponse',
);
export type ConversationResponse = z.infer<typeof conversationResponseSchema>;

export const conversationDetailResponseSchema = successResponseSchema(
  chatConversationDetailSchema,
  'ConversationDetailResponse',
);
export type ConversationDetailResponse = z.infer<typeof conversationDetailResponseSchema>;
