import { z } from 'zod';

export const CHAT_ROLES = ['user', 'assistant'] as const;
export type ChatRole = (typeof CHAT_ROLES)[number];

export const CHAT_MAX_MESSAGES = 10;
export const CHAT_MAX_TEXT_LENGTH = 2000;
export const CHAT_MAX_QUESTION_LENGTH = 500;

export const chatTurnSchema = z.object({
  role: z.enum(CHAT_ROLES),
  text: z.string().trim().min(1).max(CHAT_MAX_TEXT_LENGTH),
});
export type ChatTurn = z.infer<typeof chatTurnSchema>;

export const chatBodySchema = z.object({
  messages: z
    .array(chatTurnSchema)
    .min(1)
    .max(CHAT_MAX_MESSAGES)
    .refine((turns) => turns.at(-1)?.role === 'user', 'The last message must come from the user')
    .refine(questionsAreShort, `A question has at most ${CHAT_MAX_QUESTION_LENGTH} characters`),
});
export type ChatBody = z.infer<typeof chatBodySchema>;

function questionsAreShort(turns: ChatTurn[]): boolean {
  return turns.every(
    ({ role, text }) => role !== 'user' || text.length <= CHAT_MAX_QUESTION_LENGTH,
  );
}

export const chatStatusSchema = z.object({
  ready: z.boolean().describe('false while the assistant is waking up or down.'),
});
export type ChatStatus = z.infer<typeof chatStatusSchema>;
