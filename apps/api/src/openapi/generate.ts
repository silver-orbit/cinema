import { composeApi } from '@/app.module';
import { AccessTokenService } from '@/common/auth';
import { DB_SCHEMA } from '@/config';
import { OTP_TTL_MINUTES, type AuthMailer, type AuthOtp } from '@/modules/auth';
import { TmdbClient } from '@/modules/movies';
import type { BookingLookupMailer, BookingLookupSessions } from '@/modules/orders';
import type { EmailChangeMailer } from '@/modules/users';
import { createDb } from '@repo/backend/database';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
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
const otp: AuthOtp = {
  ttlMinutes: OTP_TTL_MINUTES,
  issueCode: async () => '',
  verifyCode: async () => undefined,
  holdCooldown: async () => undefined,
};
const mailer: AuthMailer & EmailChangeMailer & BookingLookupMailer = {
  send: async () => undefined,
};
const lookupSessions: BookingLookupSessions = {
  ttlSeconds: 600,
  create: async () => {
    throw new Error('Unexpected lookup session during OpenAPI generation');
  },
  find: async () => undefined,
  end: async () => undefined,
};

const unexpectedChat = async () => {
  throw new Error('Unexpected chat during OpenAPI generation');
};

try {
  const document = buildOpenApiDocument(
    composeApi({
      db,
      accessTokens,
      payments: {
        listAttempts: () => Promise.reject(new Error('Not available while generating OpenAPI')),
        transferNotes: () => Promise.reject(new Error('Not available while generating OpenAPI')),
        listReconciliations: () =>
          Promise.reject(new Error('Not available while generating OpenAPI')),
        getReconciliation: () =>
          Promise.reject(new Error('Not available while generating OpenAPI')),
        closeReconciliation: () =>
          Promise.reject(new Error('Not available while generating OpenAPI')),
        createLink: async () => {
          throw new Error('Unexpected payment call during OpenAPI generation');
        },
        cancel: async () => {
          throw new Error('Unexpected payment call during OpenAPI generation');
        },
      },
      chats: {
        open: unexpectedChat,
        isReady: async () => false,
        list: unexpectedChat,
        get: unexpectedChat,
        rename: unexpectedChat,
        delete: unexpectedChat,
      },
      chatQuota: {
        take: async () => undefined,
        giveBack: async () => undefined,
      },
      otp,
      mailer,
      lookupSessions,
      http: { allowedOrigins: [] },
      // Without a token the client never calls TMDB.
      tmdb: new TmdbClient({ accessToken: undefined, timeoutMs: 5000 }),
    }).routeGroups,
  );
  writeFileSync(output, `${JSON.stringify(document, null, 2)}\n`);
  console.log(`OpenAPI written to ${output}`);
} finally {
  await db.destroy();
}
