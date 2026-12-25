import type { ChatMessage, ChatMessageStatus } from '@repo/contracts';

export type Conversation = { id: string; title: string; updatedAt: Date };

export type StoredMessage = Pick<ChatMessage, 'id' | 'role' | 'parts' | 'status'> & {
  createdAt: Date;
};

/** Every access names the owner, so nobody reaches the conversation of someone else. */
export type ConversationKey = { id: string; userId: string };

export type NewQuestion = ConversationKey & { title: string; text: string; historySize: number };

export type NewAnswer = {
  id: string;
  conversationId: string;
  parts: object[];
  status: ChatMessageStatus;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
};
