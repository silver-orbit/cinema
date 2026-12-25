import { SERVICE_NAME, type AiConfig } from '@/config';
import type { ChatConversations, ChatStreams, ConversationKey, OpenChatInput } from '@/modules/ai';
import {
  createServiceClient,
  createServiceTokenSigner,
  importServicePrivateKey,
  ResourceNotFoundException,
  ServiceCallException,
  ServiceUnavailableException,
  type ServiceClient,
  type ServiceRequest,
} from '@repo/backend';
import {
  chatConversationDetailSchema,
  chatConversationSchema,
  REQUEST_ID_HEADER,
} from '@repo/contracts';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import { z } from 'zod';

const CONVERSATIONS = '/internal/conversations';

const conversationPageSchema = z.object({
  items: z.array(chatConversationSchema),
  page: z.int(),
  limit: z.int(),
  total: z.int(),
});

/** Client for the internal `ai` service. An answer is a stream, so `open` does not use axios. */
export class AiClient implements ChatStreams, ChatConversations {
  private readonly signToken: ReturnType<typeof createServiceTokenSigner>;
  private readonly call: ServiceClient;

  constructor(private readonly config: AiConfig) {
    this.signToken = createServiceTokenSigner(
      SERVICE_NAME,
      importServicePrivateKey(config.servicePrivateKey),
    );
    this.call = createServiceClient({ baseUrl: config.baseUrl, timeoutMs: config.timeoutMs });
  }

  async open({ userId, body, signal, requestId }: OpenChatInput): Promise<Readable> {
    const token = await this.signToken('ai', 'chat:create');
    const response = await fetch(`${this.config.baseUrl}/internal/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        [REQUEST_ID_HEADER]: requestId,
      },
      body: JSON.stringify({ ...body, userId }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(this.config.timeoutMs)]),
    }).catch((cause: unknown) => {
      throw new ServiceUnavailableException({ cause });
    });

    if (response.status === 404) throw conversationNotFound();
    if (!response.ok || !response.body) {
      throw new ServiceUnavailableException({ cause: `ai answered ${response.status}` });
    }
    return Readable.fromWeb(response.body as ReadableStream);
  }

  list(userId: string, page: number, limit: number) {
    return this.manage(conversationPageSchema, { method: 'GET', params: { userId, page, limit } });
  }

  get(key: ConversationKey) {
    return this.manage(chatConversationDetailSchema, { method: 'GET', ...target(key) });
  }

  rename(key: ConversationKey, title: string) {
    return this.manage(chatConversationSchema, {
      method: 'PATCH',
      ...target(key),
      data: { title },
    });
  }

  async delete(key: ConversationKey): Promise<void> {
    await this.manage(z.null(), { method: 'DELETE', ...target(key) });
  }

  /** Render starts a sleeping service on this request, which takes about a minute. */
  async isReady(): Promise<boolean> {
    const signal = AbortSignal.timeout(this.config.timeoutMs);
    const response = await fetch(new URL('/health', this.config.baseUrl), { signal }).catch(
      () => undefined,
    );
    return response?.ok ?? false;
  }

  private async manage<S extends z.ZodType>(schema: S, request: ServiceRequest) {
    const token = await this.signToken('ai', 'conversations:manage');
    try {
      return await this.call(schema, {
        url: CONVERSATIONS,
        headers: { Authorization: `Bearer ${token}` },
        ...request,
      });
    } catch (error) {
      if (error instanceof ServiceCallException && error.status === 404) {
        throw conversationNotFound();
      }
      throw error;
    }
  }
}

function target({ userId, id }: ConversationKey) {
  return { url: `${CONVERSATIONS}/${id}`, params: { userId } };
}

function conversationNotFound() {
  return new ResourceNotFoundException({ message: 'Conversation not found' });
}
