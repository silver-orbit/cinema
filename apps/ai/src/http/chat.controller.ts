import type { CinemaAgent } from '@/agent';
import type { ChatBody } from '@repo/contracts';
import { pipeUIMessageStreamToResponse, toUIMessageStream, type UIMessageChunk } from 'ai';
import type { Request, Response } from 'express';

export class ChatController {
  constructor(private readonly agent: CinemaAgent) {}

  async chat({ messages }: ChatBody, req: Request, res: Response): Promise<void> {
    const abort = new AbortController();
    res.once('close', () => abort.abort());

    const result = this.agent.run({ turns: messages, signal: abort.signal, logger: req.log });
    await pipeUIMessageStreamToResponse({
      response: res,
      stream: toUIMessageStream({ stream: result.stream, sendReasoning: false }).pipeThrough(
        showTimeout(),
      ),
    });
  }
}

/** Only a run out of time ends with `abort` while someone still listens; browsers show nothing for it. */
function showTimeout() {
  return new TransformStream<UIMessageChunk, UIMessageChunk>({
    transform: (chunk, controller) =>
      controller.enqueue(
        chunk.type === 'abort' ? { type: 'error', errorText: 'The answer took too long.' } : chunk,
      ),
  });
}
