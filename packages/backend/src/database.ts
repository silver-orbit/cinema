import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import knex, { type Knex } from 'knex';
import type { Client } from 'pg';

export type Db = Knex;

/** OID of Postgres `date`. */
const DATE_OID = 1082;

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
        // Keep `date` as 'YYYY-MM-DD', not a Date at local midnight.
        conn.setTypeParser(DATE_OID, (value: string) => value);
        conn
          .query(`SET statement_timeout = ${env.DB_STATEMENT_TIMEOUT_MS}`)
          .then(() => done(), done);
      },
    },
  });
}

export async function checkDatabase(db: Db): Promise<void> {
  await db.raw('select 1');
}

const SCRIPT_FILE = /\.(ts|js)$/;

/**
 * Migrations in `dir`, named without the file extension. Knex's own directory loader keeps the
 * extension in the name, so `.ts` (dev, tsx) and `.js` (built image) would not share a history.
 */
function fileMigrations(dir: string): Knex.MigrationSource<string> {
  return {
    getMigrations: async () => (await readdir(dir)).filter((file) => SCRIPT_FILE.test(file)).sort(),
    getMigrationName: (file) => file.replace(SCRIPT_FILE, ''),
    getMigration: (file) => import(pathToFileURL(join(dir, file)).href),
  };
}

type Context = { db: Db; schema: string; directory: string };

function migrationConfig({ schema, directory }: Context): Knex.MigratorConfig {
  return { schemaName: schema, migrationSource: fileMigrations(join(directory, 'migrations')) };
}

/** Prints the migrations Knex ran. Knex types the result `[batch, names]` as `any`. */
function report(result: unknown, done: string, none: string) {
  const [, names] = result as [number, string[]];
  console.log(names.length ? `${done}: ${names.join(', ')}` : none);
}

async function migrate(ctx: Context) {
  await ctx.db.raw('CREATE SCHEMA IF NOT EXISTS ??', [ctx.schema]);
  // A rolled-back image may run on a schema that already has newer migrations; let it start.
  const config = { ...migrationConfig(ctx), disableMigrationsListValidation: true };
  report(await ctx.db.migrate.latest(config), 'Applied', 'Already up to date');
}

async function rollback(ctx: Context) {
  const config = migrationConfig(ctx);
  report(await ctx.db.migrate.rollback(config), 'Rolled back', 'Nothing to roll back');
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** Reads settings only, never the database, so a refusal changes nothing. */
function checkReset({ db }: Context): void {
  if (process.env.NODE_ENV === 'production')
    throw new Error('db reset is not available in production');
  // The parsed settings, not the URL: `?host=` in the query wins over the host in front.
  const { host } = (db.client as { connectionSettings: { host?: string } }).connectionSettings;
  if (!host || !LOCAL_HOSTS.has(host.toLowerCase()))
    throw new Error('db reset only works on a database on this machine. Check DATABASE_URL.');
}

/** Deletes everything the service stored. */
async function drop({ db, schema }: Context) {
  await db.raw('DROP SCHEMA IF EXISTS ?? CASCADE', [schema]);
  console.log(`Dropped: ${schema}`);
}

async function seed(ctx: Context) {
  const directory = join(ctx.directory, 'seeds');
  if (!existsSync(directory)) return;
  const [files]: [string[]] = await ctx.db.seed.run({ directory });
  console.log(`Seeded: ${files.length} file(s)`);
}

const commands: Record<string, ((ctx: Context) => void | Promise<void>)[]> = {
  migrate: [migrate],
  rollback: [rollback],
  seed: [seed],
  setup: [migrate, seed],
  // `npm run db:reset` checks every service with this before it drops the first one.
  'reset-check': [checkReset],
  reset: [checkReset, drop, migrate, seed],
};

/** Runs `db <command>` for an app: migrations and seeds live in `<directory>/migrations|seeds`. */
export async function runDatabaseCommand(
  schema: string,
  directory: string,
  connect: () => Db,
  command = process.argv[2],
) {
  const steps = command ? commands[command] : undefined;
  if (!steps) {
    console.error(`Usage: db <${Object.keys(commands).join('|')}>`);
    process.exitCode = 1;
    return;
  }

  const db = connect();
  try {
    for (const step of steps) await step({ db, schema, directory });
  } finally {
    await db.destroy();
  }
}
