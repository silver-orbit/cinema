import {
  closeReconciliationBodySchema,
  reconciliationCasesQuerySchema,
  reconciliationParamsSchema,
} from '@repo/backend';
import type { Endpoint, InternalRoute } from '@repo/backend/internal-http';
import type { ReconciliationsController } from './reconciliations.controller';
import {
  reconciliationDetailResponseSchema,
  reconciliationPageResponseSchema,
} from './reconciliations.dto';

export const listReconciliationsRoute = {
  method: 'get',
  path: '/internal/reconciliations',
  scope: 'payments:read',
  operationId: 'listReconciliations',
  summary: 'List reconciliation cases',
  query: reconciliationCasesQuerySchema,
  response: reconciliationPageResponseSchema,
  status: 200,
  errors: [],
} satisfies InternalRoute;

export const getReconciliationRoute = {
  method: 'get',
  path: '/internal/reconciliations/:id',
  scope: 'payments:read',
  operationId: 'getReconciliation',
  summary: 'Read a reconciliation case detail',
  params: reconciliationParamsSchema,
  response: reconciliationDetailResponseSchema,
  status: 200,
  errors: [404],
} satisfies InternalRoute;

export const closeReconciliationRoute = {
  method: 'post',
  path: '/internal/reconciliations/:id/close',
  scope: 'reconciliations:close',
  operationId: 'closeReconciliation',
  summary: 'Close a pending reconciliation case',
  params: reconciliationParamsSchema,
  body: closeReconciliationBodySchema,
  response: reconciliationDetailResponseSchema,
  status: 200,
  errors: [404, 409],
} satisfies InternalRoute;

export const reconciliationsRoutes = [
  listReconciliationsRoute,
  getReconciliationRoute,
  closeReconciliationRoute,
];

export function reconciliationsEndpoints(controller: ReconciliationsController): Endpoint[] {
  return [
    {
      route: listReconciliationsRoute,
      handler: async (req, res) => {
        const query = listReconciliationsRoute.query.parse(req.query);
        res
          .set('Cache-Control', 'no-store')
          .status(listReconciliationsRoute.status)
          .json(await controller.list(query));
      },
    },
    {
      route: getReconciliationRoute,
      handler: async (req, res) => {
        const params = getReconciliationRoute.params.parse(req.params);
        res
          .set('Cache-Control', 'no-store')
          .status(getReconciliationRoute.status)
          .json(await controller.getById(params.id));
      },
    },
    {
      route: closeReconciliationRoute,
      handler: async (req, res) => {
        const params = closeReconciliationRoute.params.parse(req.params);
        const body = closeReconciliationRoute.body.parse(req.body);
        res
          .set('Cache-Control', 'no-store')
          .status(closeReconciliationRoute.status)
          .json(await controller.close(params.id, body));
      },
    },
  ];
}
