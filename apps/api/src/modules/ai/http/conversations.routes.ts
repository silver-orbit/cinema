import { defineRoutes, route } from '@/common/http';
import { noStore } from '@/common/middlewares';
import { lowercaseIdParamsSchema as params, pageQuerySchema } from '@/common/requests';
import { renameChatConversationBodySchema } from '@repo/contracts';
import type { ConversationsController } from './conversations.controller';
import {
  conversationDetailResponseSchema,
  conversationPageResponseSchema,
  conversationResponseSchema,
} from './conversations.dto';

const NOT_FOUND =
  'Returns 404 NOT_FOUND for an unknown id and for the conversation of someone else.';

/** Conversations are private, so each route also checks that the session is still alive. */
const shared = {
  access: 'authenticated' as const,
  checkSessionIfPresent: true,
  before: [noStore],
};

export function conversationsRoutes(controller: ConversationsController) {
  return defineRoutes('/ai/conversations', 'AI', [
    route({
      ...shared,
      method: 'get',
      path: '/',
      operationId: 'listConversations',
      summary: 'List my conversations with the assistant, latest first',
      request: { query: pageQuerySchema },
      response: conversationPageResponseSchema,
      errors: [503],
      handler: ({ auth, query }) => controller.list(auth.userId, query),
    }),
    route({
      ...shared,
      method: 'get',
      path: '/:id',
      operationId: 'getConversation',
      summary: 'Read one of my conversations with its latest messages',
      description: NOT_FOUND,
      request: { params },
      response: conversationDetailResponseSchema,
      errors: [404, 503],
      handler: ({ auth, params }) => controller.get({ userId: auth.userId, id: params.id }),
    }),
    route({
      ...shared,
      method: 'patch',
      path: '/:id',
      operationId: 'renameConversation',
      summary: 'Rename one of my conversations',
      description: NOT_FOUND,
      request: { params, body: renameChatConversationBodySchema },
      response: conversationResponseSchema,
      errors: [404, 503],
      handler: ({ auth, params, body }) =>
        controller.rename({ userId: auth.userId, id: params.id }, body.title),
    }),
    route({
      ...shared,
      method: 'delete',
      path: '/:id',
      operationId: 'deleteConversation',
      summary: 'Delete one of my conversations and its messages',
      description: NOT_FOUND,
      request: { params },
      status: 204,
      errors: [404, 503],
      handler: ({ auth, params }) => controller.delete({ userId: auth.userId, id: params.id }),
    }),
  ]);
}
