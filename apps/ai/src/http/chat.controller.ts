import type { ChatService } from '@/services/chat.service';
import type { ChatBody } from '@repo/contracts';
import { pipeUIMessageStreamToResponse } from 'ai';
import type { Request, Response } from 'express';

export class ChatController {
  constructor(private readonly chats: ChatService) {}

  async chat(body: ChatBody & { userId: string }, req: Request, res: Response): Promise<void> {
    const abort = new AbortController();
    res.once('close', () => abort.abort());

    const stream = await this.chats.ask({ ...body, signal: abort.signal, logger: req.log });
    await pipeUIMessageStreamToResponse({ response: res, stream });
  }
}
