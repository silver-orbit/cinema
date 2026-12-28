import type { ChatBody, ChatConversation, ChatConversationDetail, Page } from '@repo/contracts';
import type { Readable } from 'node:stream';

/** `signal` aborts when the customer stops the answer or leaves. */
export type OpenChatInput = {
  userId: string;
  body: ChatBody;
  signal: AbortSignal;
  requestId: string;
};

export type ConversationKey = { userId: string; id: string };

export interface ChatStreams {
  /** Opens the event stream that answers one question. */
  open(input: OpenChatInput): Promise<Readable>;
  /** Also wakes a sleeping service. */
  isReady(): Promise<boolean>;
}

/** Every call names the owner. The conversation of someone else is not found. */
export interface ChatConversations {
  list(userId: string, page: number, limit: number): Promise<Page<ChatConversation>>;
  get(key: ConversationKey): Promise<ChatConversationDetail>;
  rename(key: ConversationKey, title: string): Promise<ChatConversation>;
  delete(key: ConversationKey): Promise<void>;
}

export interface ChatQuota {
  /** Counts one question. Throws when a limit is reached or the counter is unavailable. */
  take(userId: string): Promise<void>;
  /** Gives the question back when it got no answer. */
  giveBack(userId: string): Promise<void>;
}
