import type { Endpoint, InternalRoute } from '@repo/backend/internal-http';
import { chatBodySchema } from '@repo/contracts';
import { z } from 'zod';
import type { ChatController } from './chat.controller';

export const chatRoute = {
  method: 'post',
  path: '/internal/chat',
  scope: 'chat:create',
  operationId: 'chat',
  summary: 'Stream an answer to the conversation',
  body: chatBodySchema,
  response: z.string(),
  contentType: 'text/event-stream',
  status: 200,
  errors: [],
} satisfies InternalRoute;

export function chatEndpoint(controller: ChatController): Endpoint {
  return {
    route: chatRoute,
    handler: (req, res) => controller.chat(chatRoute.body.parse(req.body), req, res),
  };
}
