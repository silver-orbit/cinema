import { sendEmailBodySchema } from '@repo/backend';
import type { RequestHandler } from 'express';
import type { EmailsController } from './emails.controller';

/** POST /api/v1/emails. Mounted after `requireServiceToken` (aud=notification, scope=emails:send). */
export function sendEmailHandler(controller: EmailsController): RequestHandler {
  return async (req, res) => {
    const body = sendEmailBodySchema.parse(req.body);
    res.status(202).json(await controller.send(body));
  };
}
