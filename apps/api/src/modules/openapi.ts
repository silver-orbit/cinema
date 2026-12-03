import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { registerUsersOpenApi } from './users/users.openapi';

/** Registers the paths of every module. Add each new module here. */
export function registerModulesOpenApi(registry: OpenAPIRegistry) {
  registerUsersOpenApi(registry);
}
