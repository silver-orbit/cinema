import type { Endpoint } from '@repo/backend/internal-http';
import { CinemaAgent, type CinemaAgentDeps } from './agent';
import { ChatController } from './http/chat.controller';
import { chatEndpoint } from './http/chat.routes';
import { conversationEndpoints } from './http/conversations.routes';
import type { ConversationsRepository } from './model';
import { ChatService } from './services/chat.service';
import { ConversationsService } from './services/conversations.service';

export type AppModuleDeps = CinemaAgentDeps & { conversations: ConversationsRepository };

export function createAppModule({ conversations, ...agentDeps }: AppModuleDeps): Endpoint[] {
  const chats = new ChatService(new CinemaAgent(agentDeps), conversations);
  return [
    chatEndpoint(new ChatController(chats)),
    ...conversationEndpoints(new ConversationsService(conversations)),
  ];
}
