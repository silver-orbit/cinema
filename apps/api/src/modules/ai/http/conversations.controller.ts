import type { PageQuery } from '@/common/requests';
import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { ChatConversations, ConversationKey } from '../services/chat.ports';
import type {
  ConversationDetailResponse,
  ConversationPageResponse,
  ConversationResponse,
} from './conversations.dto';

export class ConversationsController {
  constructor(private readonly conversations: ChatConversations) {}

  async list(userId: string, { page, limit }: PageQuery): Promise<ConversationPageResponse> {
    return PaginatedResponse.of(await this.conversations.list(userId, page, limit));
  }

  async get(key: ConversationKey): Promise<ConversationDetailResponse> {
    return SuccessResponse.of(await this.conversations.get(key));
  }

  async rename(key: ConversationKey, title: string): Promise<ConversationResponse> {
    return SuccessResponse.of(await this.conversations.rename(key, title));
  }

  delete(key: ConversationKey): Promise<void> {
    return this.conversations.delete(key);
  }
}
