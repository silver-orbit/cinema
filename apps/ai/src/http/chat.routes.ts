import type { Endpoint, InternalRoute } from '@repo/backend/internal-http';
import { chatBodySchema } from '@repo/contracts';
import { z } from 'zod';
import type { ChatController } from './chat.controller';

/** `api` has checked the session, so `userId` is trusted. */
const bodySchema = chatBodySchema.extend({ userId: z.uuid() });

export const chatRoute = {
  method: 'post',
  path: '/internal/chat',
  scope: 'chat:create',
  operationId: 'chat',
  summary: 'Save a question and stream its answer',
  body: bodySchema,
  response: z.string(),
  contentType: 'text/event-stream',
  status: 200,
  errors: [404],
} satisfies InternalRoute;

export function chatEndpoint(controller: ChatController): Endpoint {
  return {
    route: chatRoute,
    handler: (req, res) => controller.chat(chatRoute.body.parse(req.body), req, res),
  };
}
