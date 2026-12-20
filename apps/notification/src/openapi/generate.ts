import { serviceDocument } from '@repo/backend/openapi';
import { writeFileSync } from 'node:fs';
import { SERVICE_NAME } from '@/config';
import { emailsRoute } from '@/http/emails.routes';

const document = serviceDocument(SERVICE_NAME, [emailsRoute]);
writeFileSync(
  new URL('../../openapi.json', import.meta.url),
  JSON.stringify(document, null, 2) + '\n',
);
