import type { CinemaAgent } from '@/agent';
import type { ChatBody } from '@repo/contracts';
import { pipeUIMessageStreamToResponse, toUIMessageStream } from 'ai';
import type { Request, Response } from 'express';

export class ChatController {
  constructor(private readonly agent: CinemaAgent) {}

  async chat({ messages }: ChatBody, req: Request, res: Response): Promise<void> {
    const abort = new AbortController();
    res.once('close', () => abort.abort());

    const result = this.agent.run({ turns: messages, signal: abort.signal, logger: req.log });
    await pipeUIMessageStreamToResponse({
      response: res,
      stream: toUIMessageStream({ stream: result.stream, sendReasoning: false }),
    });
  }
}
