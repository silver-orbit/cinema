import { type AppConfig, createAppConfig } from './app.config';
import { type AuthConfig, createAuthConfig } from './auth.config';
import type { Env } from './env';

export class ConfigService {
  readonly app: AppConfig;
  readonly auth: AuthConfig;

  constructor(env: Env) {
    this.app = createAppConfig(env);
    this.auth = createAuthConfig(env);
  }
}
