import { SuccessResponse, type ChatBody } from '@repo/contracts';
import type { Request, Response } from 'express';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ChatService } from '../services/chat.service';
import type { ChatStatusResponse } from './chat.dto';

// `no-transform` turns off compression and `X-Accel-Buffering` turns off Nginx buffering.
const STREAM_HEADERS = {
  'Content-Type': 'text/event-stream',
  'Cache-Control': 'no-cache, no-transform',
  'X-Accel-Buffering': 'no',
  'x-vercel-ai-ui-message-stream': 'v1',
};

type AskInput = { userId: string; body: ChatBody; req: Request; res: Response };

export class ChatController {
  constructor(private readonly chats: ChatService) {}

  async ask({ userId, body, req, res }: AskInput): Promise<void> {
    const signal = abortOnClose(res);
    const stream = await this.chats.ask({ userId, body, signal, requestId: String(req.id) });
    res.set(STREAM_HEADERS);
    await relay(stream, req, res);
  }

  async status(): Promise<ChatStatusResponse> {
    return SuccessResponse.of(await this.chats.status());
  }
}

/** Aborts when the browser leaves, so the model stops generating. */
function abortOnClose(res: Response): AbortSignal {
  const abort = new AbortController();
  res.once('close', () => abort.abort());
  return abort.signal;
}

/** The status is already sent, so a broken stream can only be logged. */
async function relay(stream: Readable, req: Request, res: Response): Promise<void> {
  try {
    await pipeline(stream, res);
  } catch (err) {
    const reason = err instanceof Error ? err.name : 'unknown';
    req.log.info({ reason }, 'chat stream ended early');
  }
}
