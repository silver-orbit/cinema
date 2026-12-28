import { createDb, runDatabaseCommand } from '@repo/backend/database';
import { DB_SCHEMA, loadDatabaseEnv } from '@/config';

await runDatabaseCommand(DB_SCHEMA, import.meta.dirname, () =>
  createDb(DB_SCHEMA, loadDatabaseEnv()),
);
