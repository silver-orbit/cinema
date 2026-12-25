import { z } from 'zod';

export const CHAT_ROLES = ['user', 'assistant'] as const;
export type ChatRole = (typeof CHAT_ROLES)[number];

export const CHAT_MESSAGE_STATUSES = ['completed', 'stopped', 'failed'] as const;
export type ChatMessageStatus = (typeof CHAT_MESSAGE_STATUSES)[number];

export const CHAT_MAX_QUESTION_LENGTH = 500;
export const CHAT_MAX_TITLE_LENGTH = 100;

/** The web creates `conversationId`; the first question with a new id starts the conversation. */
export const chatBodySchema = z.object({
  conversationId: z.uuid().toLowerCase(),
  text: storedText(CHAT_MAX_QUESTION_LENGTH),
});
export type ChatBody = z.infer<typeof chatBodySchema>;

export const chatStatusSchema = z.object({
  ready: z.boolean().describe('false while the assistant is waking up or down.'),
});
export type ChatStatus = z.infer<typeof chatStatusSchema>;

export const chatConversationSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  updatedAt: z.iso.datetime().describe('Time of the last question.'),
});
export type ChatConversation = z.infer<typeof chatConversationSchema>;

export const chatMessageSchema = z.object({
  id: z.uuid(),
  role: z.enum(CHAT_ROLES),
  parts: z
    .array(z.record(z.string(), z.unknown()))
    .describe('Parts of an AI SDK UI message: text, and lookups with the data of their cards.'),
  status: z.enum(CHAT_MESSAGE_STATUSES),
  createdAt: z.iso.datetime(),
});
export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const chatConversationDetailSchema = chatConversationSchema.extend({
  messages: z.array(chatMessageSchema).describe('The latest 100 messages, oldest first.'),
});
export type ChatConversationDetail = z.infer<typeof chatConversationDetailSchema>;

export const renameChatConversationBodySchema = z.object({
  title: storedText(CHAT_MAX_TITLE_LENGTH),
});
export type RenameChatConversationBody = z.infer<typeof renameChatConversationBodySchema>;

/** Postgres cannot store the NUL character. */
function storedText(maxLength: number) {
  return z
    .string()
    .trim()
    .min(1)
    .max(maxLength)
    .refine((text) => !text.includes('\0'), 'NUL characters are not allowed');
}
