import { serviceDocument } from '@repo/backend/openapi';
import { writeFileSync } from 'node:fs';
import { SERVICE_NAME } from '@/config';
import { paymentsRoute } from '@/http/payments.routes';
import { mockRoutes } from '@/providers/mock/mock.routes';

const document = serviceDocument(SERVICE_NAME, [paymentsRoute, ...mockRoutes]);
writeFileSync(
  new URL('../../openapi.json', import.meta.url),
  JSON.stringify(document, null, 2) + '\n',
);
