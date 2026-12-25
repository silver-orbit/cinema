import type { ChatBody } from '@repo/contracts';
import type { Readable } from 'node:stream';

/** `signal` aborts when the customer stops the answer or leaves. */
export type OpenChatInput = { body: ChatBody; signal: AbortSignal; requestId: string };

export interface ChatStreams {
  /** Opens the event stream that answers one question. */
  open(input: OpenChatInput): Promise<Readable>;
  /** Also wakes a sleeping service. */
  isReady(): Promise<boolean>;
}

export interface ChatQuota {
  /** Counts one question. Throws when a limit is reached or the counter is unavailable. */
  take(userId: string): Promise<void>;
  /** Gives the question back when it got no answer. */
  giveBack(userId: string): Promise<void>;
}
