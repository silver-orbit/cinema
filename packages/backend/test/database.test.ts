import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runDatabaseCommand, type Db } from '../src/database';

function fakeDb() {
  const db = {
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

  it('keeps the check on rollback', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { db, connect } = fakeDb();

    await runDatabaseCommand('api', directory, connect, 'rollback');

    expect(db.migrate.rollback).toHaveBeenCalledWith(
      expect.not.objectContaining({ disableMigrationsListValidation: true }),
    );
  });
});
