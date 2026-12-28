import type { Conversation, ConversationKey, ConversationsRepository } from '@/model';
import { ResourceNotFoundException } from '@repo/backend';

const DETAIL_MESSAGES = 100;

/** An unknown id and the id of someone else look the same to the caller. */
export class ConversationsService {
  constructor(private readonly conversations: ConversationsRepository) {}

  list(userId: string, page: number, limit: number) {
    return this.conversations.list(userId, page, limit);
  }

  async get(key: ConversationKey) {
    const conversation = found(await this.conversations.find(key));
    return {
      ...conversation,
      messages: await this.conversations.messages(key.id, DETAIL_MESSAGES),
    };
  }

  async rename(key: ConversationKey, title: string): Promise<Conversation> {
    return found(await this.conversations.rename(key, title));
  }

  async delete(key: ConversationKey): Promise<void> {
    found((await this.conversations.delete(key)) || undefined);
  }
}

function found<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new ResourceNotFoundException({ message: 'Conversation not found' });
  }
  return value;
}
