import { databaseTests } from '@repo/backend/test-database';
import { resolve } from 'node:path';

export const { testDatabase, useTestDb } = databaseTests(
  'payment',
  resolve(import.meta.dirname, '../..'),
);
