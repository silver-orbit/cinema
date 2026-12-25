import type { RouteGroup } from '@/common/http';
import { ChatController } from './http/chat.controller';
import { chatRoutes } from './http/chat.routes';
import { ConversationsController } from './http/conversations.controller';
import { conversationsRoutes } from './http/conversations.routes';
import type { ChatConversations, ChatQuota, ChatStreams } from './services/chat.ports';
import { ChatService } from './services/chat.service';

export type AiModuleDeps = {
  chats: ChatStreams;
  conversations: ChatConversations;
  quota: ChatQuota;
};
export type AiModule = { routes: RouteGroup[] };

export function createAiModule({ chats, conversations, quota }: AiModuleDeps): AiModule {
  return {
    routes: [
      chatRoutes(new ChatController(new ChatService(chats, quota))),
      conversationsRoutes(new ConversationsController(conversations)),
    ],
  };
}
