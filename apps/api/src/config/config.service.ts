import { type AppConfig, createAppConfig } from './app.config';
import { type AuthConfig, createAuthConfig } from './auth.config';
import type { Env } from './env';
import { createNotificationConfig, type NotificationConfig } from './notification.config';
import { createTmdbConfig, type TmdbConfig } from './tmdb.config';

export class ConfigService {
  readonly app: AppConfig;
  readonly auth: AuthConfig;
  readonly notification: NotificationConfig;
  readonly tmdb: TmdbConfig;

  constructor(env: Env) {
    this.app = createAppConfig(env);
    this.auth = createAuthConfig(env);
    this.notification = createNotificationConfig(env);
    this.tmdb = createTmdbConfig(env);
  }
}
