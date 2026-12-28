import { sendEmailBodySchema } from '@repo/backend';
import type { Endpoint, InternalRoute } from '@repo/backend/internal-http';
import type { EmailsController } from './emails.controller';
import { sendEmailResponseSchema } from './emails.dto';

export const emailsRoute = {
  method: 'post',
  path: '/internal/emails',
  scope: 'emails:send',
  operationId: 'sendEmail',
  summary: 'Accept a templated email for delivery',
  body: sendEmailBodySchema,
  response: sendEmailResponseSchema,
  status: 202,
  errors: [503],
} satisfies InternalRoute;

export function emailsEndpoint(controller: EmailsController): Endpoint {
  const route = emailsRoute;
  return {
    route,
    handler: async (req, res) => {
      const body = route.body.parse(req.body);
      res.status(route.status).json(await controller.send(body));
    },
  };
}
