import type { ChatStatus } from '@repo/contracts';
import { Readable } from 'node:stream';
import { AnswerWatch } from './answer-watch';
import type { ChatQuota, ChatStreams, OpenChatInput } from './chat.ports';

export class ChatService {
  constructor(
    private readonly chats: ChatStreams,
    private readonly quota: ChatQuota,
  ) {}

  /** Counted before the model runs, so questions sent at the same time cannot pass the limit. */
  async ask(input: OpenChatInput): Promise<Readable> {
    const { userId, signal } = input;
    await this.quota.take(userId);
    try {
      const answer = await this.chats.open(input);
      return Readable.from(this.relay(userId, answer, signal));
    } catch (error) {
      await this.giveBack(userId, signal);
      throw error;
    }
  }

  async status(): Promise<ChatStatus> {
    return { ready: await this.chats.isReady() };
  }

  private async *relay(userId: string, answer: Readable, signal: AbortSignal) {
    const watch = new AnswerWatch();
    try {
      for await (const chunk of answer as AsyncIterable<Buffer>) {
        watch.see(chunk);
        yield chunk;
      }
    } finally {
      if (!watch.hasText) await this.giveBack(userId, signal);
    }
  }

  /** A stopped question stays counted, or asking and stopping would get around the limit. */
  private async giveBack(userId: string, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return;
    // Losing one question is better than replacing the real error with this one.
    await this.quota.giveBack(userId).catch(() => undefined);
  }
}
