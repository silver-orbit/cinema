import type { RouteGroup } from '@/common/http';
import { ChatController } from './http/chat.controller';
import { chatRoutes } from './http/chat.routes';
import type { ChatQuota, ChatStreams } from './services/chat.ports';
import { ChatService } from './services/chat.service';

export type AiModuleDeps = { chats: ChatStreams; quota: ChatQuota };
export type AiModule = { routes: RouteGroup[] };

export function createAiModule({ chats, quota }: AiModuleDeps): AiModule {
  return { routes: [chatRoutes(new ChatController(new ChatService(chats, quota)))] };
}
