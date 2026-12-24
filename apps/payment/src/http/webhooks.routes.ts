import type { RequestHandler } from 'express';
import type { WebhooksController } from './webhooks.controller';

export const PAYOS_WEBHOOK_PATH = '/webhooks/payos';

export type WebhookRoute = {
  path: string;
  handler: RequestHandler;
};

/**
 * External PayOS webhook endpoint (`POST /webhooks/payos`).
 * Intentionally mounted outside `/api/v1` without internal service-token headers;
 * authenticity is verified solely via PayOS's HMAC-SHA256 payload signature.
 */
export function payosWebhookRoute(controller: WebhooksController): WebhookRoute {
  return {
    path: PAYOS_WEBHOOK_PATH,
    handler: async (req, res) => {
      res.status(200).json(await controller.handlePayos(req.body));
    },
  };
}
