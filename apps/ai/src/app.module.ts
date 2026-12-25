import type { Endpoint } from '@repo/backend/internal-http';
import { CinemaAgent, type CinemaAgentDeps } from './agent';
import { ChatController } from './http/chat.controller';
import { chatEndpoint } from './http/chat.routes';

export function createAppModule(deps: CinemaAgentDeps): Endpoint[] {
  return [chatEndpoint(new ChatController(new CinemaAgent(deps)))];
}
