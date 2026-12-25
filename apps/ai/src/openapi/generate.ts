import { serviceDocument } from '@repo/backend/openapi';
import { writeFileSync } from 'node:fs';
import { SERVICE_NAME } from '@/config';
import { chatRoute } from '@/http/chat.routes';
import { conversationRoutes } from '@/http/conversations.routes';

const document = serviceDocument(SERVICE_NAME, [chatRoute, ...conversationRoutes]);
writeFileSync(
  new URL('../../openapi.json', import.meta.url),
  JSON.stringify(document, null, 2) + '\n',
);
