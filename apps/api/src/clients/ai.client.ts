import { SERVICE_NAME, type AiConfig } from '@/config';
import type { ChatStreams, OpenChatInput } from '@/modules/ai';
import {
  createServiceTokenSigner,
  importServicePrivateKey,
  ServiceUnavailableException,
} from '@repo/backend';
import { REQUEST_ID_HEADER } from '@repo/contracts';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';

/** Client for the internal `ai` service. Its answer is a stream, so it does not use axios. */
export class AiClient implements ChatStreams {
  private readonly signToken: ReturnType<typeof createServiceTokenSigner>;

  constructor(private readonly config: AiConfig) {
    this.signToken = createServiceTokenSigner(
      SERVICE_NAME,
      importServicePrivateKey(config.servicePrivateKey),
    );
  }

  async open({ body, signal, requestId }: OpenChatInput): Promise<Readable> {
    const token = await this.signToken('ai', 'chat:create');
    const response = await fetch(`${this.config.baseUrl}/internal/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        [REQUEST_ID_HEADER]: requestId,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(this.config.timeoutMs)]),
    }).catch((cause: unknown) => {
      throw new ServiceUnavailableException({ cause });
    });

    if (!response.ok || !response.body) {
      throw new ServiceUnavailableException({ cause: `ai answered ${response.status}` });
    }
    return Readable.fromWeb(response.body as ReadableStream);
  }

  /** Render starts a sleeping service on this request, which takes about a minute. */
  async isReady(): Promise<boolean> {
    const signal = AbortSignal.timeout(this.config.timeoutMs);
    const response = await fetch(new URL('/health', this.config.baseUrl), { signal }).catch(
      () => undefined,
    );
    return response?.ok ?? false;
  }
}
