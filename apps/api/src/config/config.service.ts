import { type AiConfig, createAiConfig } from './ai.config';
import { type AppConfig, createAppConfig } from './app.config';
import { type AuthConfig, createAuthConfig } from './auth.config';
import type { Env } from './env';
import { createNotificationConfig, type NotificationConfig } from './notification.config';
import { createPaymentConfig, type PaymentConfig } from './payment.config';
import { createTmdbConfig, type TmdbConfig } from './tmdb.config';

export class ConfigService {
  readonly callback;
  readonly ai: AiConfig;
  readonly app: AppConfig;
  readonly auth: AuthConfig;
  readonly notification: NotificationConfig;
  readonly payment: PaymentConfig;
  readonly tmdb: TmdbConfig;

  constructor(env: Env) {
    this.callback =
      env.PAYMENT_CALLBACK_KEY && env.PAYMENT_CALLBACK_SECRET
        ? { apiKey: env.PAYMENT_CALLBACK_KEY, secret: env.PAYMENT_CALLBACK_SECRET }
        : undefined;
    this.ai = createAiConfig(env);
    this.app = createAppConfig(env);
    this.auth = createAuthConfig(env);
    this.notification = createNotificationConfig(env);
    this.payment = createPaymentConfig(env);
    this.tmdb = createTmdbConfig(env);
  }
}
