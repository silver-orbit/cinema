import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createDb } from '@repo/backend/database';
import { createRouteGroups } from '@/app.module';
import { DB_SCHEMA } from '@/config';
import { buildOpenApiDocument } from './document';

const output = join(import.meta.dirname, '../../openapi.json');

// Route declarations do not execute a query, so Knex never opens a connection.
const db = createDb(DB_SCHEMA, {
  DATABASE_URL: 'postgres://unused:unused@localhost/unused',
  DB_STATEMENT_TIMEOUT_MS: 5000,
});
try {
  const document = buildOpenApiDocument(createRouteGroups(db));
  writeFileSync(output, `${JSON.stringify(document, null, 2)}\n`);
  console.log(`OpenAPI written to ${output}`);
} finally {
  await db.destroy();
}
