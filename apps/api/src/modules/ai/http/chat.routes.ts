import { defineRoutes, route } from '@/common/http';
import { chatBodySchema } from '@repo/contracts';
import type { ChatController } from './chat.controller';
import { chatStatusResponseSchema } from './chat.dto';

export function chatRoutes(controller: ChatController) {
  return defineRoutes('/ai', 'AI', [
    route({
      method: 'get',
      path: '/status',
      operationId: 'getChatStatus',
      summary: 'Wake the assistant and check that it is ready',
      access: 'authenticated',
      response: chatStatusResponseSchema,
      handler: () => controller.status(),
    }),
    route({
      method: 'post',
      path: '/chat',
      operationId: 'chat',
      summary: 'Ask the assistant and stream its answer',
      description:
        'Server-Sent Events in the AI SDK UI message format. A new `conversationId` starts a conversation. ' +
        'Returns 404 NOT_FOUND when the conversation belongs to someone else.',
      access: 'authenticated',
      checkSessionIfPresent: true,
      stream: true,
      request: { body: chatBodySchema },
      errors: [404, 503],
      handler: ({ auth, body, req, res }) =>
        controller.ask({ userId: auth.userId, body, req, res }),
    }),
  ]);
}
