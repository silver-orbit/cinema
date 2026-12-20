import { databaseTests } from '@repo/backend/test-database';
import { resolve } from 'node:path';

export const { testDatabase, useTestDb } = databaseTests(
  'api',
  resolve(import.meta.dirname, '../..'),
);
