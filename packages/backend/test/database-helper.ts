import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { createDb, runDatabaseCommand, type Db } from '../src/database';
import { afterAll, beforeAll, beforeEach } from 'vitest';

export function databaseTests(app: 'api' | 'payment' | 'notification' | 'ai', root: string) {
  const envFile = join(root, '.env');

  function testDatabase() {
    const localUrl = () =>
      existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')).TEST_DATABASE_URL : undefined;
    const url = process.env.TEST_DATABASE_URL ?? localUrl();
    if (!url) throw new Error(`Set TEST_DATABASE_URL in the environment or apps/${app}/.env`);

    const schema = `${app}_test_${randomUUID().replaceAll('-', '')}`;
    const connect = () => createDb(schema, { DATABASE_URL: url, DB_STATEMENT_TIMEOUT_MS: 5000 });
    const db = connect();

    afterAll(async () => {
      try {
        await db.raw('DROP SCHEMA IF EXISTS ?? CASCADE', [schema]);
      } finally {
        await db.destroy();
      }
    });

    return { db, schema, connect, url };
  }

  function useTestDb(): { db: Db; url: string } {
    const { db, schema, connect, url } = testDatabase();

    beforeAll(async () => {
      const directory = join(root, 'src/db');
      await runDatabaseCommand(schema, directory, connect, 'migrate');
    });

    beforeEach(async () => {
      const tables = await db('pg_tables')
        .withSchema('pg_catalog')
        .where({ schemaname: schema })
        .whereNotIn('tablename', ['knex_migrations', 'knex_migrations_lock'])
        .pluck<string[]>('tablename');
      if (tables.length > 0) {
        const names = tables.map(() => '??.??').join(', ');
        await db.raw(
          `TRUNCATE ${names}`,
          tables.flatMap((table) => [schema, table]),
        );
      }
    });

    return { db, url };
  }

  return { testDatabase, useTestDb };
}
