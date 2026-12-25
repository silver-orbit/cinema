import type { Endpoint } from '@repo/backend/internal-http';
import type { LanguageModel } from 'ai';
import { CinemaAgent } from './agent';
import { ChatController } from './http/chat.controller';
import { chatEndpoint } from './http/chat.routes';

export type ModuleDeps = { model: LanguageModel };

export function createAppModule({ model }: ModuleDeps): Endpoint[] {
  return [chatEndpoint(new ChatController(new CinemaAgent(model)))];
}
