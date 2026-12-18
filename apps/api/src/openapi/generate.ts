import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createDb } from '@repo/backend/database';
import { createRouteGroups } from '@/app.module';
import { AccessTokenService } from '@/common/auth';
import { DB_SCHEMA } from '@/config';
import { OTP_TTL_MINUTES, type AuthMailer, type AuthOtp } from '@/modules/auth';
import { TmdbClient } from '@/modules/movies';
import type { EmailChangeMailer, EmailChangeOtp } from '@/modules/users';
import { buildOpenApiDocument } from './document';

const output = join(import.meta.dirname, '../../openapi.json');

// Route declarations do not execute a query, so Knex never opens a connection.
const db = createDb(DB_SCHEMA, {
  DATABASE_URL: 'postgres://unused:unused@localhost/unused',
  DB_STATEMENT_TIMEOUT_MS: 5000,
});
// Route handlers are never invoked by the generator.
const accessTokens = new AccessTokenService({
  secret: 'openapi-generation-only-unused-secret',
  issuer: 'openapi',
  audience: 'openapi',
});
const otp: AuthOtp & EmailChangeOtp = {
  ttlMinutes: OTP_TTL_MINUTES,
  issueCode: async () => '',
  verifyCode: async () => undefined,
};
const mailer: AuthMailer & EmailChangeMailer = { send: async () => undefined };

try {
  const document = buildOpenApiDocument(
    createRouteGroups({
      db,
      accessTokens,
      otp,
      mailer,
      authOptions: { allowedOrigins: [] },
      // Without a token the client never calls TMDB.
      tmdb: new TmdbClient({ accessToken: undefined, timeoutMs: 5000 }),
    }),
  );
  writeFileSync(output, `${JSON.stringify(document, null, 2)}\n`);
  console.log(`OpenAPI written to ${output}`);
} finally {
  await db.destroy();
}
