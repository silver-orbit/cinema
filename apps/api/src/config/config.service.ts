import { type AppConfig, createAppConfig } from './app.config';
import { type AuthConfig, createAuthConfig } from './auth.config';
import type { Env } from './env';
import { createNotificationConfig, type NotificationConfig } from './notification.config';
import { createPaymentConfig, type PaymentConfig } from './payment.config';
import { createTmdbConfig, type TmdbConfig } from './tmdb.config';

export class ConfigService {
  readonly app: AppConfig;
  readonly auth: AuthConfig;
  readonly notification: NotificationConfig;
  readonly payment: PaymentConfig;
  readonly tmdb: TmdbConfig;

  constructor(env: Env) {
    this.app = createAppConfig(env);
    this.auth = createAuthConfig(env);
    this.notification = createNotificationConfig(env);
    this.payment = createPaymentConfig(env);
    this.tmdb = createTmdbConfig(env);
  }
}
