import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDb, runDatabaseCommand, type Db } from '../src/database';

function fakeDb(DATABASE_URL = 'postgres://api:api@localhost:5432/cinema') {
  const db = {
    // Parsed by the real driver, which only connects on the first query.
    client: createDb('api', { DATABASE_URL, DB_STATEMENT_TIMEOUT_MS: 5000 }).client as unknown,
    raw: vi.fn().mockResolvedValue(undefined),
    migrate: {
      latest: vi.fn().mockResolvedValue([1, []]),
      rollback: vi.fn().mockResolvedValue([1, []]),
    },
    destroy: vi.fn().mockResolvedValue(undefined),
  };
  return { db, connect: () => db as unknown as Db };
}

const directory = mkdtempSync(join(tmpdir(), 'db-cli-'));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('runDatabaseCommand', () => {
  it('migrates without requiring a file for every applied migration', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { db, connect } = fakeDb();

    await runDatabaseCommand('api', directory, connect, 'migrate');

    expect(db.raw).toHaveBeenCalledWith('CREATE SCHEMA IF NOT EXISTS ??', ['api']);
    expect(db.migrate.latest).toHaveBeenCalledWith(
      expect.objectContaining({ schemaName: 'api', disableMigrationsListValidation: true }),
    );
    expect(db.destroy).toHaveBeenCalled();
  });

  it('runs migrate then seed for setup', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { db, connect } = fakeDb();

    await runDatabaseCommand('api', directory, connect, 'setup');

    expect(db.migrate.latest).toHaveBeenCalledOnce();
    expect(db.destroy).toHaveBeenCalled();
  });

  it('prints usage for an unknown command without connecting', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const connect = vi.fn();

    await runDatabaseCommand('api', directory, connect, 'drop');

    expect(connect).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    process.exitCode = 0;
  });

  it('drops the schema, then migrates, for reset', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { db, connect } = fakeDb();

    await runDatabaseCommand('api', directory, connect, 'reset');

    expect(db.raw.mock.calls).toEqual([
      ['DROP SCHEMA IF EXISTS ?? CASCADE', ['api']],
      ['CREATE SCHEMA IF NOT EXISTS ??', ['api']],
    ]);
    expect(db.migrate.latest).toHaveBeenCalledOnce();
  });

  it.each([
    ['a cloud host', 'postgres://api:secret@aws-1.pooler.supabase.com:5432/postgres'],
    ['a host hidden in the query', 'postgres://api:secret@localhost/cinema?host=db.example.com'],
    ['a container host', 'postgres://api:secret@postgres:5432/cinema'],
  ])('refuses to reset %s without touching it', async (_case, url) => {
    const { db, connect } = fakeDb(url);

    const reset = runDatabaseCommand('api', directory, connect, 'reset');

    await expect(reset).rejects.toThrow(/only .* this machine/i);
    await expect(reset).rejects.not.toThrow(/secret/);
    expect(db.raw).not.toHaveBeenCalled();
    expect(db.migrate.latest).not.toHaveBeenCalled();
    expect(db.destroy).toHaveBeenCalled();
  });

  it('can check every service before the first one is dropped', async () => {
    const local = fakeDb();
    await runDatabaseCommand('api', directory, local.connect, 'reset-check');
    expect(local.db.raw).not.toHaveBeenCalled();
    expect(local.db.migrate.latest).not.toHaveBeenCalled();

    const cloud = fakeDb('postgres://api:secret@db.example.com/cinema');
    await expect(
      runDatabaseCommand('api', directory, cloud.connect, 'reset-check'),
    ).rejects.toThrow(/this machine/);
  });

  it('refuses to reset in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const { db, connect } = fakeDb();

    await expect(runDatabaseCommand('api', directory, connect, 'reset')).rejects.toThrow(
      /production/,
    );
    expect(db.raw).not.toHaveBeenCalled();
  });

  it('keeps the check on rollback', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { db, connect } = fakeDb();

    await runDatabaseCommand('api', directory, connect, 'rollback');

    expect(db.migrate.rollback).toHaveBeenCalledWith(
      expect.not.objectContaining({ disableMigrationsListValidation: true }),
    );
  });
});
