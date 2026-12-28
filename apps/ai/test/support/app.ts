import { generateKeyPairSync } from 'node:crypto';
import { Writable } from 'node:stream';
import { createServiceTokenSigner } from '@repo/backend';
import type { LanguageModel } from 'ai';
import { pino } from 'pino';
import { createApp } from '@/app';
import { createAppModule } from '@/app.module';
import { CatalogClient } from '@/clients/catalog.client';
import { loadEnv } from '@/config';
import type { ConversationsRepository } from '@/model';
import { memoryConversations } from './conversations';

const apiKeys = generateKeyPairSync('ed25519');
const strangerKeys = generateKeyPairSync('ed25519');

export const signAsApi = createServiceTokenSigner('api', apiKeys.privateKey);
export const signAsStranger = createServiceTokenSigner('api', strangerKeys.privateKey);

export function createTestApp(
  model: LanguageModel,
  coreUrl = 'http://127.0.0.1:1/api/v1',
  conversations: ConversationsRepository = memoryConversations().repository,
) {
  const env = loadEnv({
    NODE_ENV: 'test',
    API_SERVICE_PUBLIC_KEY: apiKeys.publicKey
      .export({ type: 'spki', format: 'der' })
      .toString('base64'),
    DATABASE_URL: 'postgres://unused',
    OPENAI_API_KEY: 'test',
  });
  const lines: string[] = [];
  const logger = pino(
    new Writable({
      write(chunk: Buffer, _encoding, done) {
        lines.push(chunk.toString());
        done();
      },
    }),
  );
  const endpoints = createAppModule({
    model,
    catalog: new CatalogClient(coreUrl),
    clock: () => new Date('2026-12-25T08:00:00.000Z'),
    conversations,
  });
  return { app: createApp({ env, logger, endpoints }), logs: () => lines.join('') };
}
