import { PAYMENT_STATUSES } from '@repo/backend';
import type { Endpoint, InternalRoute } from '@repo/backend/internal-http';
import { successResponseSchema } from '@repo/contracts';
import { z } from 'zod';
import type { MockController } from './mock.controller';

const common = {
  params: z.object({ id: z.uuid() }),
  response: successResponseSchema(
    z.object({
      id: z.uuid(),
      amount: z.int(),
      status: z.enum(PAYMENT_STATUSES),
      expiresAt: z.iso.datetime(),
      transferNote: z.string().nullable(),
    }),
  ),
  status: 200,
  developmentOnly: true,
} as const;
const get = {
  ...common,
  method: 'get',
  path: '/mock/payments/:id',
  operationId: 'getMockPayment',
  summary: 'Read mock payment status',
  scope: null,
  errors: [404],
} satisfies InternalRoute;
const settle = {
  ...common,
  method: 'post',
  path: '/mock/payments/:id/result',
  operationId: 'settleMockPayment',
  summary: 'Simulate a payment result',
  scope: 'payments:create',
  body: z
    .object({
      status: z.enum(['succeeded', 'failed']),
      occurredAt: z.iso.datetime().optional(),
    })
    .refine((data) => data.occurredAt === undefined || data.status === 'succeeded', {
      message: 'occurredAt is only allowed when status is succeeded',
      path: ['occurredAt'],
    }),
  errors: [404, 409],
} satisfies InternalRoute;
export const mockRoutes = [get, settle];

export function mockEndpoints(controller: MockController): Endpoint[] {
  return [
    {
      route: get,
      handler: async (req, res) => {
        res.status(get.status).json(await controller.get(get.params.parse(req.params).id));
      },
    },
    {
      route: settle,
      handler: async (req, res) => {
        const { status, occurredAt } = settle.body.parse(req.body);
        res
          .status(settle.status)
          .json(await controller.settle(settle.params.parse(req.params).id, status, occurredAt));
      },
    },
  ];
}
