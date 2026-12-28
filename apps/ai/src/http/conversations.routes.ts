import type { Endpoint, InternalRoute } from '@repo/backend/internal-http';
import {
  chatConversationDetailSchema,
  chatConversationSchema,
  renameChatConversationBodySchema,
  SuccessResponse,
  successResponseSchema,
  type ChatConversation,
} from '@repo/contracts';
import { z } from 'zod';
import type { Conversation } from '@/model';
import type { ConversationsService } from '@/services/conversations.service';

const PATH = '/internal/conversations';
const scope = 'conversations:manage';
const params = z.object({ id: z.uuid().toLowerCase() });
const owner = z.object({ userId: z.uuid() });

const pageSchema = z.object({
  items: z.array(chatConversationSchema),
  page: z.int(),
  limit: z.int(),
  total: z.int(),
});

const listRoute = {
  method: 'get',
  path: PATH,
  scope,
  operationId: 'listConversations',
  summary: 'List the conversations of a user, latest first',
  query: owner.extend({
    page: z.coerce.number().int().min(1),
    limit: z.coerce.number().int().min(1).max(100),
  }),
  response: successResponseSchema(pageSchema),
  status: 200,
  errors: [],
} satisfies InternalRoute;

const getRoute = {
  method: 'get',
  path: `${PATH}/:id`,
  scope,
  operationId: 'getConversation',
  summary: 'Read a conversation with its latest messages',
  params,
  query: owner,
  response: successResponseSchema(chatConversationDetailSchema),
  status: 200,
  errors: [404],
} satisfies InternalRoute;

const renameRoute = {
  method: 'patch',
  path: `${PATH}/:id`,
  scope,
  operationId: 'renameConversation',
  summary: 'Rename a conversation',
  params,
  query: owner,
  body: renameChatConversationBodySchema,
  response: successResponseSchema(chatConversationSchema),
  status: 200,
  errors: [404],
} satisfies InternalRoute;

const deleteRoute = {
  method: 'delete',
  path: `${PATH}/:id`,
  scope,
  operationId: 'deleteConversation',
  summary: 'Delete a conversation and its messages',
  params,
  query: owner,
  response: successResponseSchema(z.null()),
  status: 200,
  errors: [404],
} satisfies InternalRoute;

export const conversationRoutes = [listRoute, getRoute, renameRoute, deleteRoute];

export function conversationEndpoints(conversations: ConversationsService): Endpoint[] {
  return [
    {
      route: listRoute,
      handler: async (req, res) => {
        const { userId, page, limit } = listRoute.query.parse(req.query);
        const found = await conversations.list(userId, page, limit);
        res.json(SuccessResponse.of({ ...found, items: found.items.map(toDto) }));
      },
    },
    {
      route: getRoute,
      handler: async (req, res) => {
        const { messages, ...conversation } = await conversations.get(keyOf(req));
        res.json(SuccessResponse.of({ ...toDto(conversation), messages }));
      },
    },
    {
      route: renameRoute,
      handler: async (req, res) => {
        const { title } = renameRoute.body.parse(req.body);
        res.json(SuccessResponse.of(toDto(await conversations.rename(keyOf(req), title))));
      },
    },
    {
      route: deleteRoute,
      handler: async (req, res) => {
        await conversations.delete(keyOf(req));
        res.json(SuccessResponse.of(null));
      },
    },
  ];
}

function keyOf(req: { params: unknown; query: unknown }) {
  return { ...params.parse(req.params), ...owner.parse(req.query) };
}

function toDto({ updatedAt, ...conversation }: Conversation): ChatConversation {
  return { ...conversation, updatedAt: updatedAt.toISOString() };
}
