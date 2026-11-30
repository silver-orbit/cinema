import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import knex, { type Knex } from 'knex';
import type { Client } from 'pg';

export type Db = Knex;

type DatabaseEnv = {
  DATABASE_URL: string;
  DB_STATEMENT_TIMEOUT_MS: number;
};

export function createDb(schema: string, env: DatabaseEnv): Db {
  return knex({
    client: 'pg',
    connection: env.DATABASE_URL,
    searchPath: [schema],
    pool: {
      min: 0,
      max: 10,
      afterCreate(conn: Client, done: (error?: Error) => void) {
        conn
          .query(`SET statement_timeout = ${env.DB_STATEMENT_TIMEOUT_MS}`)
          .then(() => done(), done);
      },
    },
  });
}

const SCRIPT_FILE = /\.(ts|js)$/;
const commands = ['migrate', 'rollback', 'seed', 'setup'];

export async function runDatabaseCommand(
  schema: string,
  directory: string,
  connect: () => Db,
  command = process.argv[2],
) {
  if (!command || !commands.includes(command)) {
    console.error(`Usage: db <${commands.join('|')}>`);
    process.exitCode = 1;
    return;
  }

  const db = connect();
  try {
    const migrationsDir = join(directory, 'migrations');
    const migrationSource: Knex.MigrationSource<string> = {
      getMigrations: async () =>
        readdirSync(migrationsDir)
          .filter((file) => SCRIPT_FILE.test(file))
          .sort(),
      // TypeScript and built JavaScript files share one migration history.
      getMigrationName: (file) => file.replace(SCRIPT_FILE, ''),
      getMigration: (file) => import(pathToFileURL(join(migrationsDir, file)).href),
    };
    const migrations = { schemaName: schema, migrationSource };

    if (command === 'migrate' || command === 'setup') {
      await db.raw('CREATE SCHEMA IF NOT EXISTS ??', [schema]);
      const [, applied] = (await db.migrate.latest(migrations)) as [number, string[]];
      console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Already up to date');
    }

    if (command === 'rollback') {
      const [, reverted] = (await db.migrate.rollback(migrations)) as [number, string[]];
      console.log(reverted.length ? `Rolled back: ${reverted.join(', ')}` : 'Nothing to roll back');
    }

    const seedsDir = join(directory, 'seeds');
    if ((command === 'seed' || command === 'setup') && existsSync(seedsDir)) {
      const [files] = (await db.seed.run({ directory: seedsDir })) as [string[]];
      console.log(`Seeded: ${files.length} file(s)`);
    }
  } finally {
    await db.destroy();
  }
}
