import { serviceDocument } from '@repo/backend/openapi';
import { writeFileSync } from 'node:fs';
import { SERVICE_NAME } from '@/config';
import { historyRoutes } from '@/http/history.routes';
import { paymentsRoute } from '@/http/payments.routes';
import { reconciliationsRoutes } from '@/http/reconciliations.routes';
import { mockRoutes } from '@/providers/mock/mock.routes';

const document = serviceDocument(SERVICE_NAME, [
  paymentsRoute,
  ...historyRoutes,
  ...reconciliationsRoutes,
  ...mockRoutes,
]);
writeFileSync(
  new URL('../../openapi.json', import.meta.url),
  JSON.stringify(document, null, 2) + '\n',
);
