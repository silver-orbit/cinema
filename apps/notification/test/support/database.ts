import { databaseTests } from '@repo/backend/test-database';
import { resolve } from 'node:path';

export const { testDatabase, useTestDb } = databaseTests(
  'notification',
  resolve(import.meta.dirname, '../..'),
);
